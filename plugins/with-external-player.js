const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('expo/config-plugins');

const MODULE_KT = `package com.flixdlp.modflix

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap

class ExternalPlayerModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "ExternalPlayerModule"

  @ReactMethod
  fun openVideo(
    url: String,
    mimeType: String?,
    title: String?,
    headers: ReadableMap?,
    promise: Promise
  ) {
    val cleanUrl = url.trim()
    if (!cleanUrl.startsWith("http://", ignoreCase = true) &&
        !cleanUrl.startsWith("https://", ignoreCase = true)) {
      promise.reject("INVALID_URL", "Stream URL must start with http:// or https://")
      return
    }

    val resolvedMime = if (!mimeType.isNullOrBlank()) mimeType else "video/*"
    val uri = Uri.parse(cleanUrl)

    val viewIntent = Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(uri, resolvedMime)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      if (!title.isNullOrBlank()) {
        putExtra("title", title)
      }
      if (headers != null) {
        val headerList = ArrayList<String>()
        val iter = headers.keySetIterator()
        while (iter.hasNextKey()) {
          val key = iter.nextKey()
          val value = headers.getString(key) ?: continue
          if (key.isNotBlank() && value.isNotBlank()) {
            headerList.add(key)
            headerList.add(value)
            if (key.equals("user-agent", ignoreCase = true)) {
              putExtra("User-Agent", value)
            }
          }
        }
        if (headerList.isNotEmpty()) {
          putExtra("headers", headerList.toTypedArray())
        }
      }
    }

    try {
      val chooser = Intent.createChooser(viewIntent, "Open video with").apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      val activity = reactContext.currentActivity
      if (activity != null) {
        activity.startActivity(chooser)
      } else {
        reactContext.startActivity(chooser)
      }
      promise.resolve(true)
    } catch (e: ActivityNotFoundException) {
      promise.reject("NO_PLAYER", "No video player app found. Install VLC, MX Player, or mpv.")
    } catch (e: Exception) {
      promise.reject("OPEN_FAILED", e.message ?: "Failed to launch external video player")
    }
  }
}
`;

const PACKAGE_KT = `package com.flixdlp.modflix

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class ExternalPlayerPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    return listOf(ExternalPlayerModule(reactContext))
  }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
    return emptyList()
  }
}
`;

module.exports = function withExternalPlayer(config) {
  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    if (!manifest.queries) manifest.queries = [{ intent: [] }];
    const q = manifest.queries[0];
    if (!q.intent) q.intent = [];
    const hasVideoQuery = q.intent.some((item) =>
      (item.data || []).some((d) => d.$ && d.$['android:mimeType'] === 'video/*')
    );
    if (!hasVideoQuery) {
      q.intent.push({
        action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
        data: [{ $: { 'android:mimeType': 'video/*' } }],
      });
    }
    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    (cfg) => {
      const targetDir = path.join(
        cfg.modRequest.platformProjectRoot,
        'app/src/main/java/com/flixdlp/modflix'
      );
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(path.join(targetDir, 'ExternalPlayerModule.kt'), MODULE_KT, 'utf8');
      fs.writeFileSync(path.join(targetDir, 'ExternalPlayerPackage.kt'), PACKAGE_KT, 'utf8');
      return cfg;
    },
  ]);

  config = withMainApplication(config, (cfg) => {
    if (!cfg.modResults.contents.includes('ExternalPlayerPackage()')) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        '// add(MyReactNativePackage())',
        'add(ExternalPlayerPackage())'
      );
    }
    return cfg;
  });

  return config;
};
