package com.bad.yap.mobile

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import java.io.File
import java.lang.ref.WeakReference

class MainActivity : TauriActivity() {
  companion object {
    private const val PREFS_NAME = "yap_theme"
    private const val KEY_THEME_MODE = "theme_mode"

    @Volatile
    private var webViewRef: WeakReference<WebView>? = null

    fun dispatchMediaAction(action: String, value: Long) {
      val wv = webViewRef?.get() ?: return
      wv.post {
        wv.evaluateJavascript(
          "window.__YAP_MEDIA_ACTION__ && window.__YAP_MEDIA_ACTION__('$action', $value);",
          null
        )
      }
    }
  }

  private fun savedThemeMode(): String {
    return getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .getString(KEY_THEME_MODE, "system") ?: "system"
  }

  private fun resolveIsDark(mode: String, config: Configuration = resources.configuration): Boolean {
    return when (mode) {
      "dark" -> true
      "light" -> false
      else -> (config.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    }
  }

  private fun applySystemBars(isDark: Boolean) {
    val barStyle = if (isDark) {
      SystemBarStyle.dark(Color.TRANSPARENT)
    } else {
      SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
    }
    enableEdgeToEdge(statusBarStyle = barStyle, navigationBarStyle = barStyle)
    val bgColor = if (isDark) Color.parseColor("#050506") else Color.parseColor("#F4F5F8")
    window.decorView.setBackgroundColor(bgColor)
    webViewRef?.get()?.setBackgroundColor(bgColor)
    val insets = WindowCompat.getInsetsController(window, window.decorView)
    insets.isAppearanceLightStatusBars = !isDark
    insets.isAppearanceLightNavigationBars = !isDark
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      window.isStatusBarContrastEnforced = false
      window.isNavigationBarContrastEnforced = false
    }
  }

  private var pendingApkPath: String? = null

  private fun launchApkInstaller(apkPath: String): String {
    return try {
      val source = File(apkPath)
      if (!source.exists()) return "error:Файл обновления не найден"

      val cacheRoot = cacheDir.canonicalFile
      val resolved = source.canonicalFile
      val targetFile = if (resolved.path.startsWith(cacheRoot.path)) {
        resolved
      } else {
        val dest = File(cacheRoot, "yap-mobile-update.apk")
        resolved.copyTo(dest, overwrite = true)
        dest
      }

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
        pendingApkPath = targetFile.absolutePath
        val intent = Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:$packageName")
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        startActivity(intent)
        return "permission_required"
      }

      pendingApkPath = null
      val uri = FileProvider.getUriForFile(this, "${packageName}.fileprovider", targetFile)
      val installIntent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      startActivity(installIntent)
      "started"
    } catch (e: Exception) {
      "error:${e.message ?: "Не удалось запустить установку"}"
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    val isDark = resolveIsDark(savedThemeMode())
    applySystemBars(isDark)
    super.onCreate(savedInstanceState)
    applySystemBars(isDark)
    requestRuntimePermissions()
  }

  override fun onResume() {
    super.onResume()
    val queued = pendingApkPath
    if (queued != null && (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls())) {
      pendingApkPath = null
      launchApkInstaller(queued)
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    val mode = savedThemeMode()
    if (mode == "system") {
      applySystemBars(resolveIsDark(mode, newConfig))
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webViewRef = WeakReference(webView)
    val isDark = resolveIsDark(savedThemeMode())
    webView.setBackgroundColor(if (isDark) Color.parseColor("#050506") else Color.parseColor("#F4F5F8"))
    webView.addJavascriptInterface(MediaBridge(this), "YapAndroidMedia")
    webView.addJavascriptInterface(SystemBridge(this), "YapAndroidSystem")
  }

  private fun requestRuntimePermissions() {
    val needed = mutableListOf<String>()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_AUDIO) != PackageManager.PERMISSION_GRANTED) {
        needed.add(Manifest.permission.READ_MEDIA_AUDIO)
      }
      if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
        needed.add(Manifest.permission.POST_NOTIFICATIONS)
      }
    } else {
      if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
        needed.add(Manifest.permission.READ_EXTERNAL_STORAGE)
      }
    }
    if (needed.isNotEmpty()) {
      ActivityCompat.requestPermissions(this, needed.toTypedArray(), 1001)
    }
  }

  private class SystemBridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun setThemeMode(mode: String, isDark: Boolean) {
      val normalized = when (mode) {
        "dark", "light", "system" -> mode
        else -> "system"
      }
      activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        .edit()
        .putString(KEY_THEME_MODE, normalized)
        .apply()
      activity.runOnUiThread {
        activity.applySystemBars(isDark)
      }
    }

    @JavascriptInterface
    fun installApk(apkPath: String): String {
      return activity.launchApkInstaller(apkPath)
    }
  }

  private class MediaBridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun updateState(
      title: String,
      artist: String,
      album: String,
      playing: Boolean,
      positionMs: Long,
      durationMs: Long
    ) {
      val intent = Intent(activity, MediaPlaybackService::class.java).apply {
        action = MediaPlaybackService.ACTION_UPDATE
        putExtra(MediaPlaybackService.EXTRA_TITLE, title)
        putExtra(MediaPlaybackService.EXTRA_ARTIST, artist)
        putExtra(MediaPlaybackService.EXTRA_ALBUM, album)
        putExtra(MediaPlaybackService.EXTRA_PLAYING, playing)
        putExtra(MediaPlaybackService.EXTRA_POSITION, positionMs)
        putExtra(MediaPlaybackService.EXTRA_DURATION, durationMs)
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        activity.startForegroundService(intent)
      } else {
        activity.startService(intent)
      }
    }
  }
}
