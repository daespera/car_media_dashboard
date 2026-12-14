package com.navmedia.dashboard;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(MediaFolderPlugin.class);
    super.onCreate(savedInstanceState);

    Window window = getWindow();
    int bgColor = Color.parseColor("#0B0F17");
    window.setStatusBarColor(bgColor);
    window.setNavigationBarColor(bgColor);

    View decorView = window.getDecorView();
    WindowInsetsControllerCompat controller =
      WindowCompat.getInsetsController(window, decorView);
    if (controller != null) {
      controller.setAppearanceLightStatusBars(false);
      controller.setAppearanceLightNavigationBars(false);
    }

    View contentView = findViewById(android.R.id.content);
    if (contentView != null) {
      contentView.setBackgroundColor(bgColor);
      ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
        Insets bars = windowInsets.getInsets(
          WindowInsetsCompat.Type.systemBars() |
          WindowInsetsCompat.Type.displayCutout()
        );
        Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
        int bottom = Math.max(bars.bottom, ime.bottom);
        view.setPadding(bars.left, bars.top, bars.right, bottom);
        return WindowInsetsCompat.CONSUMED;
      });
      ViewCompat.requestApplyInsets(contentView);
    }
  }
}
