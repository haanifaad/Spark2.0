package com.zohinx.spark.mobile.wear

import android.app.Application
import com.zohinx.spark.mobile.wear.core.WatchAvatarFiles
import com.zohinx.spark.mobile.wear.core.WatchKeychain
import com.zohinx.spark.mobile.wear.core.WearHaptics
import com.zohinx.spark.mobile.wear.data.WearPreferences
import com.zohinx.spark.mobile.wear.surface.WearSurfaces

class WearApplication : Application() {
  override fun onCreate() {
    super.onCreate()
    WearPreferences.install(this)
    WatchKeychain.install(this)
    WatchAvatarFiles.install(this)
    WearHaptics.install(this)
    WearSurfaces.install(this)
  }
}
