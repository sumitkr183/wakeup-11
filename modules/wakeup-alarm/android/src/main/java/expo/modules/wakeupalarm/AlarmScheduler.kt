package expo.modules.wakeupalarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.util.Log
import org.json.JSONObject

data class AlarmSpec(
  val id: String,
  val wakeupId: String,
  val fireAt: Long,
  val title: String,
  val body: String,
) {
  fun toJson(): String =
    JSONObject()
      .put("id", id)
      .put("wakeupId", wakeupId)
      .put("fireAt", fireAt)
      .put("title", title)
      .put("body", body)
      .toString()

  companion object {
    fun fromJson(json: String?): AlarmSpec? =
      try {
        json?.let {
          val o = JSONObject(it)
          AlarmSpec(o.getString("id"), o.getString("wakeupId"), o.getLong("fireAt"), o.optString("title"), o.optString("body"))
        }
      } catch (e: Exception) {
        null
      }
  }
}

/**
 * Schedules alarms with AlarmManager.setAlarmClock: the most reliable trigger
 * Android offers. It fires on time in Doze and survives the app being swiped
 * away. Alarms are also kept in SharedPreferences so they can be re-armed
 * after a reboot (the system drops them on boot).
 */
object AlarmScheduler {
  private const val TAG = "WakeupAlarm"
  private const val PREFS = "expo.modules.wakeupalarm.alarms"
  const val ACTION_FIRE = "expo.modules.wakeupalarm.FIRE"
  const val EXTRA_ALARM = "alarm"

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun alarmManager(context: Context) = context.getSystemService(AlarmManager::class.java)

  fun canScheduleExact(context: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarmManager(context).canScheduleExactAlarms()

  private fun firePendingIntent(context: Context, id: String, alarm: AlarmSpec?, flags: Int): PendingIntent? {
    val intent = Intent(context, AlarmReceiver::class.java)
      .setAction(ACTION_FIRE)
      // The data URI makes each alarm's PendingIntent distinct.
      .setData(Uri.parse("wakeupalarm://alarm/" + Uri.encode(id)))
    alarm?.let { intent.putExtra(EXTRA_ALARM, it.toJson()) }
    return PendingIntent.getBroadcast(context, 0, intent, flags or PendingIntent.FLAG_IMMUTABLE)
  }

  /** Opens the app (used by the alarm-clock icon, the notification and the full-screen intent). */
  fun launchPendingIntent(context: Context): PendingIntent {
    val intent = (context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent())
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return PendingIntent.getActivity(
      context,
      0,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  /** Schedules or replaces the alarm with this id. */
  fun schedule(context: Context, alarm: AlarmSpec) {
    prefs(context).edit().putString(alarm.id, alarm.toJson()).apply()
    arm(context, alarm)
  }

  private fun arm(context: Context, alarm: AlarmSpec) {
    val operation = firePendingIntent(context, alarm.id, alarm, PendingIntent.FLAG_UPDATE_CURRENT) ?: return
    val manager = alarmManager(context)
    try {
      if (canScheduleExact(context)) {
        manager.setAlarmClock(AlarmManager.AlarmClockInfo(alarm.fireAt, launchPendingIntent(context)), operation)
      } else {
        // Exact alarms were revoked in Settings: still ring, possibly a few minutes late.
        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, alarm.fireAt, operation)
      }
    } catch (e: SecurityException) {
      Log.w(TAG, "Exact alarm not allowed, falling back to an inexact alarm", e)
      manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, alarm.fireAt, operation)
    }
  }

  fun cancel(context: Context, id: String) {
    firePendingIntent(context, id, null, PendingIntent.FLAG_NO_CREATE)?.let {
      alarmManager(context).cancel(it)
      it.cancel()
    }
    prefs(context).edit().remove(id).apply()
  }

  /** Ids of alarms still waiting to fire. */
  fun scheduledIds(context: Context): List<String> {
    val now = System.currentTimeMillis()
    val editor = prefs(context).edit()
    val ids = mutableListOf<String>()
    for ((id, value) in prefs(context).all) {
      val alarm = AlarmSpec.fromJson(value as? String)
      if (alarm == null || alarm.fireAt <= now) editor.remove(id) else ids.add(id)
    }
    editor.apply()
    return ids
  }

  fun markFired(context: Context, id: String) {
    prefs(context).edit().remove(id).apply()
  }

  /** After a reboot or app update the system has dropped our alarms; set them again. */
  fun rearmAll(context: Context) {
    val now = System.currentTimeMillis()
    val editor = prefs(context).edit()
    for ((id, value) in prefs(context).all) {
      val alarm = AlarmSpec.fromJson(value as? String)
      if (alarm == null || alarm.fireAt <= now) editor.remove(id) else arm(context, alarm)
    }
    editor.apply()
  }
}
