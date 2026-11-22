package expo.modules.wakeupalarm

import android.app.Notification
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.os.Build
import android.content.Context
import android.content.Intent
import android.util.Log

/** Fired by AlarmManager at alarm time, even if the app process was killed. */
class AlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != AlarmScheduler.ACTION_FIRE) return
    val alarm = AlarmSpec.fromJson(intent.getStringExtra(AlarmScheduler.EXTRA_ALARM)) ?: return
    AlarmScheduler.markFired(context, alarm.id)
    try {
      AlarmService.start(context, alarm.wakeupId, alarm.title, alarm.body, fromBackground = true)
    } catch (e: Exception) {
      // E.g. exact alarms were revoked, so this inexact alarm may not start a
      // foreground service. Ring with an alarm-channel notification instead.
      Log.e("WakeupAlarm", "Could not start the alarm service", e)
      postFallbackNotification(context, alarm)
    }
    WakeupAlarmModule.notifyRing(alarm.wakeupId)
  }

  private fun postFallbackNotification(context: Context, alarm: AlarmSpec) {
    try {
      val open = AlarmScheduler.launchPendingIntent(context)
      // "wakeup-alarm" is created by the JS app (ALARM_CHANNEL_ID): alarm sound on the alarm stream.
      val builder =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          Notification.Builder(context, "wakeup-alarm")
        } else {
          @Suppress("DEPRECATION")
          Notification.Builder(context).setPriority(Notification.PRIORITY_MAX)
        }
      @Suppress("DiscouragedApi")
      val icon = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
        .takeIf { it != 0 } ?: context.applicationInfo.icon
      val notification = builder
        .setSmallIcon(icon)
        .setContentTitle(alarm.title.ifEmpty { "Time to wake up" })
        .setContentText(alarm.body.ifEmpty { "Open the app to check in." })
        .setCategory(Notification.CATEGORY_ALARM)
        .setVisibility(Notification.VISIBILITY_PUBLIC)
        .setAutoCancel(true)
        .setContentIntent(open)
        .setFullScreenIntent(open, true)
        .build()
      context.getSystemService(NotificationManager::class.java).notify(alarm.id.hashCode(), notification)
    } catch (e: Exception) {
      Log.e("WakeupAlarm", "Could not post the fallback alarm notification", e)
    }
  }
}

/** The system clears alarms on reboot (and may on app update); restore them. */
class RestoreAlarmsReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED,
      Intent.ACTION_MY_PACKAGE_REPLACED,
      "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED" -> AlarmScheduler.rearmAll(context)
    }
  }
}
