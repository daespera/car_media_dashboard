package com.navmedia.dashboard;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
  name = "MediaFolder",
  permissions = {
    @Permission(
      strings = {
        "android.permission.READ_MEDIA_AUDIO",
        "android.permission.READ_MEDIA_VIDEO"
      },
      alias = "media"
    ),
    @Permission(
      strings = { Manifest.permission.READ_EXTERNAL_STORAGE },
      alias = "storage"
    )
  }
)
public class MediaFolderPlugin extends Plugin {

  private static final String PREFS_NAME = "nav_media_vlc_prefs";
  private static final String KEY_MUSIC_TREE_URI = "music_tree_uri";
  private static final String KEY_EXTERNAL_TREE_URI = "external_tree_uri";
  private static final int MAX_SCANNED_ITEMS = 2500;

  private static final Set<String> AUDIO_EXTENSIONS = new HashSet<>(
    Arrays.asList(
      "mp3",
      "flac",
      "wav",
      "aac",
      "m4a",
      "ogg",
      "opus",
      "wma",
      "alac"
    )
  );

  private static final Set<String> VIDEO_EXTENSIONS = new HashSet<>(
    Arrays.asList(
      "mp4",
      "mkv",
      "avi",
      "mov",
      "webm",
      "m4v",
      "ts",
      "flv",
      "wmv",
      "3gp",
      "mpg",
      "mpeg"
    )
  );

  private final ExecutorService executor = Executors.newSingleThreadExecutor();
  private String pendingPickerMode = "music";

  @PluginMethod
  public void pickFolder(PluginCall call) {
    String mode = call.getString("mode", "music");
    pendingPickerMode = "external".equals(mode) ? "external" : "music";

    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
    intent.addFlags(
      Intent.FLAG_GRANT_READ_URI_PERMISSION |
      Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION |
      Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
    );

    startActivityForResult(call, intent, "onFolderPickedResult");
  }

  @ActivityCallback
  public void onFolderPickedResult(PluginCall call, ActivityResult result) {
    if (call == null) return;
    if (
      result.getResultCode() != Activity.RESULT_OK ||
      result.getData() == null ||
      result.getData().getData() == null
    ) {
      call.reject("Folder selection cancelled", "CANCELLED");
      return;
    }

    final Uri treeUri = result.getData().getData();
    final int flags = result.getData().getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION;
    final String mode = pendingPickerMode;

    try {
      getContext()
        .getContentResolver()
        .takePersistableUriPermission(
          treeUri,
          flags != 0 ? flags : Intent.FLAG_GRANT_READ_URI_PERMISSION
        );
    } catch (SecurityException ignored) {
      // Some providers do not support persistable permissions; immediate scan still works.
    }

    SharedPreferences prefs = getContext()
      .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    String prefKey = "external".equals(mode)
      ? KEY_EXTERNAL_TREE_URI
      : KEY_MUSIC_TREE_URI;
    prefs.edit().putString(prefKey, treeUri.toString()).apply();

    executor.execute(() -> {
      try {
        JSObject payload = scanTreeUri(treeUri);
        payload.put("found", true);
        payload.put("mode", mode);
        call.resolve(payload);
      } catch (Exception ex) {
        call.reject("Failed to scan selected folder: " + ex.getMessage(), ex);
      }
    });
  }

  @PluginMethod
  public void loadSavedFolder(PluginCall call) {
    String mode = call.getString("mode", "music");
    String prefKey = "external".equals(mode)
      ? KEY_EXTERNAL_TREE_URI
      : KEY_MUSIC_TREE_URI;

    SharedPreferences prefs = getContext()
      .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    String savedUriStr = prefs.getString(prefKey, null);

    if (savedUriStr == null || savedUriStr.trim().isEmpty()) {
      JSObject empty = new JSObject();
      empty.put("found", false);
      empty.put("items", new JSArray());
      call.resolve(empty);
      return;
    }

    final Uri treeUri = Uri.parse(savedUriStr);
    executor.execute(() -> {
      try {
        JSObject payload = scanTreeUri(treeUri);
        payload.put("found", true);
        payload.put("mode", mode);
        call.resolve(payload);
      } catch (Exception ex) {
        JSObject fallback = new JSObject();
        fallback.put("found", false);
        fallback.put("items", new JSArray());
        call.resolve(fallback);
      }
    });
  }

  @PluginMethod
  public void scanDeviceMedia(PluginCall call) {
    String alias = Build.VERSION.SDK_INT >= 33 ? "media" : "storage";
    if (getPermissionState(alias) != PermissionState.GRANTED) {
      requestPermissionForAlias(alias, call, "onMediaPermissionResult");
      return;
    }

    executor.execute(() -> {
      try {
        JSObject payload = queryMediaStore();
        call.resolve(payload);
      } catch (Exception ex) {
        call.reject("Failed to scan device media: " + ex.getMessage(), ex);
      }
    });
  }

  @PermissionCallback
  public void onMediaPermissionResult(PluginCall call) {
    if (call == null) return;
    String alias = Build.VERSION.SDK_INT >= 33 ? "media" : "storage";
    if (getPermissionState(alias) != PermissionState.GRANTED) {
      call.reject("Storage media permission denied", "PERMISSION_DENIED");
      return;
    }

    executor.execute(() -> {
      try {
        JSObject payload = queryMediaStore();
        call.resolve(payload);
      } catch (Exception ex) {
        call.reject("Failed to scan device media: " + ex.getMessage(), ex);
      }
    });
  }

  private JSObject scanTreeUri(Uri treeUri) {
    ContentResolver resolver = getContext().getContentResolver();
    String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
    String rootFolderName = extractRootFolderName(resolver, treeUri, rootDocId);

    JSArray items = new JSArray();
    ArrayDeque<String[]> queue = new ArrayDeque<>();
    Set<String> visitedDirs = new HashSet<>();
    queue.add(new String[] { rootDocId, "" });

    String[] projection = new String[] {
      DocumentsContract.Document.COLUMN_DOCUMENT_ID,
      DocumentsContract.Document.COLUMN_DISPLAY_NAME,
      DocumentsContract.Document.COLUMN_MIME_TYPE,
      DocumentsContract.Document.COLUMN_SIZE
    };

    while (!queue.isEmpty() && items.length() < MAX_SCANNED_ITEMS) {
      String[] current = queue.poll();
      if (current == null) continue;
      String currentDocId = current[0];
      String currentRelPath = current[1];
      if (!visitedDirs.add(currentDocId)) continue;

      Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(
        treeUri,
        currentDocId
      );

      try (
        Cursor cursor = resolver.query(
          childrenUri,
          projection,
          null,
          null,
          null
        )
      ) {
        if (cursor == null) continue;

        int idCol = cursor.getColumnIndex(
          DocumentsContract.Document.COLUMN_DOCUMENT_ID
        );
        int nameCol = cursor.getColumnIndex(
          DocumentsContract.Document.COLUMN_DISPLAY_NAME
        );
        int mimeCol = cursor.getColumnIndex(
          DocumentsContract.Document.COLUMN_MIME_TYPE
        );
        int sizeCol = cursor.getColumnIndex(
          DocumentsContract.Document.COLUMN_SIZE
        );

        while (cursor.moveToNext() && items.length() < MAX_SCANNED_ITEMS) {
          String docId = idCol >= 0 ? cursor.getString(idCol) : null;
          String displayName = nameCol >= 0 ? cursor.getString(nameCol) : null;
          String mimeType = mimeCol >= 0 ? cursor.getString(mimeCol) : null;
          long sizeBytes = sizeCol >= 0 && !cursor.isNull(sizeCol)
            ? cursor.getLong(sizeCol)
            : 0L;

          if (docId == null || displayName == null) continue;

          if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mimeType)) {
            if (!displayName.startsWith(".")) {
              String nextRel = currentRelPath.isEmpty()
                ? displayName
                : currentRelPath + "/" + displayName;
              queue.add(new String[] { docId, nextRel });
            }
            continue;
          }

          MediaKind kind = classifyMedia(displayName, mimeType);
          if (kind == null) continue;

          Uri docUri = DocumentsContract.buildDocumentUriUsingTree(
            treeUri,
            docId
          );

          String folderName = currentRelPath.isEmpty()
            ? rootFolderName
            : currentRelPath.contains("/")
              ? currentRelPath.substring(currentRelPath.lastIndexOf('/') + 1)
              : currentRelPath;

          JSObject entry = new JSObject();
          entry.put("id", docId);
          entry.put("title", kind.title);
          entry.put("fileName", displayName);
          entry.put("uri", docUri.toString());
          entry.put("mimeType", mimeType != null ? mimeType : "");
          entry.put("extension", kind.extension);
          entry.put("isAudio", kind.isAudio);
          entry.put("sizeBytes", sizeBytes);
          entry.put("relativeFolderPath", currentRelPath);
          entry.put("folderName", folderName);
          items.put(entry);
        }
      } catch (SecurityException | IllegalArgumentException ignored) {
        // Skip unreadable or unmounted subdirectories without failing the whole scan
      }
    }

    JSObject result = new JSObject();
    result.put("folderUri", treeUri.toString());
    result.put("folderName", rootFolderName);
    result.put("items", items);
    return result;
  }

  private String extractRootFolderName(
    ContentResolver resolver,
    Uri treeUri,
    String rootDocId
  ) {
    try {
      Uri rootDocUri = DocumentsContract.buildDocumentUriUsingTree(
        treeUri,
        rootDocId
      );
      try (
        Cursor c = resolver.query(
          rootDocUri,
          new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME },
          null,
          null,
          null
        )
      ) {
        if (c != null && c.moveToFirst()) {
          String name = c.getString(0);
          if (name != null && !name.trim().isEmpty()) {
            return name.trim();
          }
        }
      }
    } catch (Exception ignored) {
      // Fallback to parsing rootDocId below
    }

    if (rootDocId != null) {
      int colon = rootDocId.indexOf(':');
      String afterColon = colon >= 0
        ? rootDocId.substring(colon + 1)
        : rootDocId;
      int slash = afterColon.lastIndexOf('/');
      String tail = slash >= 0 ? afterColon.substring(slash + 1) : afterColon;
      if (!tail.isEmpty()) return tail;
    }
    return "Selected Folder";
  }

  private JSObject queryMediaStore() {
    ContentResolver resolver = getContext().getContentResolver();
    JSArray items = new JSArray();

    queryMediaStoreCollection(
      resolver,
      MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
      true,
      items
    );
    queryMediaStoreCollection(
      resolver,
      MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
      false,
      items
    );

    JSObject result = new JSObject();
    result.put("folderUri", "mediastore://device");
    result.put("folderName", "Device Media");
    result.put("items", items);
    return result;
  }

  private void queryMediaStoreCollection(
    ContentResolver resolver,
    Uri collectionUri,
    boolean audioCollection,
    JSArray items
  ) {
    boolean hasRelativeCol = Build.VERSION.SDK_INT >= 29;
    String[] projection = hasRelativeCol
      ? new String[] {
          MediaStore.MediaColumns._ID,
          MediaStore.MediaColumns.DISPLAY_NAME,
          MediaStore.MediaColumns.DATA,
          MediaStore.MediaColumns.MIME_TYPE,
          MediaStore.MediaColumns.SIZE,
          "relative_path"
        }
      : new String[] {
          MediaStore.MediaColumns._ID,
          MediaStore.MediaColumns.DISPLAY_NAME,
          MediaStore.MediaColumns.DATA,
          MediaStore.MediaColumns.MIME_TYPE,
          MediaStore.MediaColumns.SIZE
        };

    try (
      Cursor cursor = resolver.query(
        collectionUri,
        projection,
        null,
        null,
        MediaStore.MediaColumns.DISPLAY_NAME + " ASC"
      )
    ) {
      if (cursor == null) return;

      int idCol = cursor.getColumnIndex(MediaStore.MediaColumns._ID);
      int nameCol = cursor.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME);
      int dataCol = cursor.getColumnIndex(MediaStore.MediaColumns.DATA);
      int mimeCol = cursor.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE);
      int sizeCol = cursor.getColumnIndex(MediaStore.MediaColumns.SIZE);
      int relCol = hasRelativeCol ? cursor.getColumnIndex("relative_path") : -1;

      while (cursor.moveToNext() && items.length() < MAX_SCANNED_ITEMS) {
        long id = idCol >= 0 ? cursor.getLong(idCol) : -1L;
        String displayName = nameCol >= 0 ? cursor.getString(nameCol) : null;
        String dataPath = dataCol >= 0 ? cursor.getString(dataCol) : null;
        String mimeType = mimeCol >= 0 ? cursor.getString(mimeCol) : null;
        long sizeBytes = sizeCol >= 0 && !cursor.isNull(sizeCol)
          ? cursor.getLong(sizeCol)
          : 0L;
        String relPath = relCol >= 0 ? cursor.getString(relCol) : null;

        if (id < 0 || displayName == null) continue;

        MediaKind kind = classifyMedia(displayName, mimeType);
        String title = kind != null ? kind.title : displayName;
        String ext = kind != null
          ? kind.extension
          : (audioCollection ? "AUDIO" : "VIDEO");

        String normalizedRel = "";
        String folderName = audioCollection ? "Music" : "Videos";
        if (relPath != null && !relPath.trim().isEmpty()) {
          normalizedRel = relPath.replaceAll("^/+|/+$", "");
          int lastSlash = normalizedRel.lastIndexOf('/');
          folderName = lastSlash >= 0
            ? normalizedRel.substring(lastSlash + 1)
            : normalizedRel;
        } else if (dataPath != null) {
          File f = new File(dataPath);
          File parent = f.getParentFile();
          if (parent != null) {
            folderName = parent.getName();
            normalizedRel = folderName;
          }
        }

        String uriString = ContentUris
          .withAppendedId(collectionUri, id)
          .toString();
        if (dataPath != null && !dataPath.isEmpty()) {
          File f = new File(dataPath);
          if (f.exists() && f.canRead()) {
            uriString = Uri.fromFile(f).toString();
          }
        }

        JSObject entry = new JSObject();
        entry.put("id", (audioCollection ? "ms_audio_" : "ms_video_") + id);
        entry.put("title", title);
        entry.put("fileName", displayName);
        entry.put("uri", uriString);
        entry.put("mimeType", mimeType != null ? mimeType : "");
        entry.put("extension", ext);
        entry.put("isAudio", kind != null ? kind.isAudio : audioCollection);
        entry.put("sizeBytes", sizeBytes);
        entry.put("relativeFolderPath", normalizedRel);
        entry.put("folderName", folderName);
        items.put(entry);
      }
    }
  }

  private MediaKind classifyMedia(String displayName, String mimeType) {
    String lowerName = displayName.toLowerCase(Locale.US);
    String lowerMime = mimeType != null ? mimeType.toLowerCase(Locale.US) : "";

    int dotIdx = displayName.lastIndexOf('.');
    String extLower = dotIdx > 0
      ? lowerName.substring(dotIdx + 1)
      : "";
    String title = dotIdx > 0
      ? displayName.substring(0, dotIdx)
      : displayName;

    boolean isAudioExt = AUDIO_EXTENSIONS.contains(extLower);
    boolean isVideoExt = VIDEO_EXTENSIONS.contains(extLower);
    boolean isAudioMime = lowerMime.startsWith("audio/");
    boolean isVideoMime = lowerMime.startsWith("video/");

    if (!isAudioExt && !isVideoExt && !isAudioMime && !isVideoMime) {
      return null;
    }

    String extLabel = !extLower.isEmpty()
      ? extLower.toUpperCase(Locale.US)
      : (isAudioMime ? "AUDIO" : "VIDEO");
    boolean isAudio = isAudioExt || (!isVideoExt && isAudioMime);
    return new MediaKind(title, extLabel, isAudio);
  }

  private static final class MediaKind {
    final String title;
    final String extension;
    final boolean isAudio;

    MediaKind(String title, String extension, boolean isAudio) {
      this.title = title;
      this.extension = extension;
      this.isAudio = isAudio;
    }
  }
}
