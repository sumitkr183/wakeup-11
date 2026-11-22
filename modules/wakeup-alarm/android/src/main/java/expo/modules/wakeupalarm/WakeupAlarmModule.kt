package expo.modules.wakeupalarm

import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.view.WindowManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class WakeupAlarmModule : Module() {
  companion object {
    @Volatile
    private var instance: WakeupAlarmModule? = null

    /** Called by the receiver when an alarm fires while the JS app is alive. */
    fun notifyRing(wakeupId: String) {
      instance?.let {
        it.sendEvent("onRing", mapOf("wakeupId" to wakeupId))
        it.setShowOverLockScreen(true)
      }
    }
  }

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("WakeupAlarm")

    Events("onRing")

    OnCreate {
      instance = this@WakeupAlarmModule
      setShowOverLockScreen(AlarmService.ringingWakeupId != null)
    }

    OnDestroy {
      if (instance === this@WakeupAlarmModule) instance = null
    }

    // The full-screen intent opens the app over the lock screen while ringing.
    OnActivityEntersForeground {
      setShowOverLockScreen(AlarmService.ringingWakeupId != null)
    }

    Function<Boolean>("canScheduleExactAlarms") {
      AlarmScheduler.canScheduleExact(context)
    }

    Function<Boolean>("canUseFullScreenIntent") {
      Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE ||
        context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()
    }

    Function("openExactAlarmSettings") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        openSettings(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM)
      }
    }

    Function("openFullScreenIntentSettings") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        openSettings(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT)
      }
    }

    // Battery optimisation can delay alarms on some phones.
    Function<Boolean>("isIgnoringBatteryOptimizations") {
      context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)
    }

    // The list screen needs no extra permission (unlike the direct request dialog).
    Function("openBatteryOptimizationSettings") {
      val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        context.startActivity(intent)
      } catch (error: ActivityNotFoundException) {
        openSettings(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
      }
    }

    AsyncFunction("schedule") { id: String, wakeupId: String, fireAt: Double, title: String, body: String ->
      AlarmScheduler.schedule(context, AlarmSpec(id, wakeupId, fireAt.toLong(), title, body))
    }

    AsyncFunction("cancel") { id: String ->
      AlarmScheduler.cancel(context, id)
    }

    AsyncFunction<List<String>>("getScheduledIds") {
      AlarmScheduler.scheduledIds(context)
    }

    Function("startRinging") { wakeupId: String, title: String, body: String ->
      AlarmService.start(context, wakeupId, title, body, fromBackground = false)
      setShowOverLockScreen(true)
    }

    Function("stopRinging") {
      AlarmService.stop(context)
      setShowOverLockScreen(false)
    }

    Function<String?>("getRingingWakeupId") {
      AlarmService.ringingWakeupId
    }
  }

  private fun openSettings(action: String) {
    val intent = Intent(action, Uri.parse("package:${context.packageName}"))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(intent)
  }

  private fun setShowOverLockScreen(show: Boolean) {
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
        activity.setShowWhenLocked(show)
        activity.setTurnScreenOn(show)
      } else {
        @Suppress("DEPRECATION")
        val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
        if (show) activity.window.addFlags(flags) else activity.window.clearFlags(flags)
      }
    }
  }
}
