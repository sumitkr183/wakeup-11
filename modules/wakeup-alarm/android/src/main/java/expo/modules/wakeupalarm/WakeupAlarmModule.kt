package expo.modules.wakeupalarm

import android.app.Activity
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
import java.lang.ref.WeakReference

class WakeupAlarmModule : Module() {
  companion object {
    @Volatile
    private var instance: WakeupAlarmModule? = null

    /**
     * The JS ring screen is open for a wake-up that isn't done yet. The app
     * stays over the lock screen while a mission pauses the sound. Otherwise
     * the lock screen would cover the app each time the sound stops and
     * uncover it each time it rings again, which looks like flickering.
     */
    @Volatile
    private var ringScreenOpen = false

    /** Called by the receiver when an alarm fires while the JS app is alive. */
    fun notifyRing(wakeupId: String) {
      instance?.let {
        it.sendEvent("onRing", mapOf("wakeupId" to wakeupId))
        it.updateLockScreen(ringing = true)
      }
    }
  }

  // The flags last applied to a window, so unchanged flags are never set
  // again. Setting them makes Android re-check the lock screen, which pauses
  // and resumes the activity, which (through OnActivityEntersForeground) would
  // set them again: a loop that flickers between the lock screen and the app.
  // Only read and written on the UI thread.
  private var appliedActivity: WeakReference<Activity>? = null
  private var appliedShow = false
  private var appliedTurnOn = false

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("WakeupAlarm")

    Events("onRing")

    OnCreate {
      instance = this@WakeupAlarmModule
      updateLockScreen()
    }

    OnDestroy {
      if (instance === this@WakeupAlarmModule) instance = null
    }

    // The full-screen intent opens the app over the lock screen while ringing.
    OnActivityEntersForeground {
      updateLockScreen()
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
      updateLockScreen(ringing = true)
    }

    Function("stopRinging") {
      AlarmService.stop(context)
      // The service clears ringingWakeupId only once it is destroyed, a moment later.
      updateLockScreen(ringing = false)
    }

    Function("setRingScreenOpen") { open: Boolean ->
      ringScreenOpen = open
      updateLockScreen()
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

  /**
   * Shows the app over the lock screen while the alarm rings or the ring
   * screen is open. Only a ringing alarm turns the screen on.
   */
  private fun updateLockScreen(ringing: Boolean = AlarmService.ringingWakeupId != null) {
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread {
      val show = ringing || ringScreenOpen
      val turnOn = ringing
      val sameActivity = appliedActivity?.get() === activity
      if (sameActivity && show == appliedShow && turnOn == appliedTurnOn) return@runOnUiThread
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
        if (!sameActivity || show != appliedShow) activity.setShowWhenLocked(show)
        if (!sameActivity || turnOn != appliedTurnOn) activity.setTurnScreenOn(turnOn)
      } else {
        @Suppress("DEPRECATION")
        val showFlag = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
        @Suppress("DEPRECATION")
        val turnOnFlag = WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
        if (show) activity.window.addFlags(showFlag) else activity.window.clearFlags(showFlag)
        if (turnOn) activity.window.addFlags(turnOnFlag) else activity.window.clearFlags(turnOnFlag)
      }
      appliedActivity = WeakReference(activity)
      appliedShow = show
      appliedTurnOn = turnOn
    }
  }
}
