package expo.modules.wakeupalarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log
import kotlin.math.ceil

/**
 * Loops the alarm sound on the ALARM audio stream and vibrates until stopped,
 * as a foreground service so it keeps going with the app closed. Shows a
 * full-screen notification that opens the app's ring screen.
 */
class AlarmService : Service() {
  companion object {
    private const val TAG = "WakeupAlarm"
    private const val ACTION_START = "expo.modules.wakeupalarm.START"
    private const val EXTRA_WAKEUP_ID = "wakeupId"
    private const val EXTRA_TITLE = "title"
    private const val EXTRA_BODY = "body"
    private const val CHANNEL_ID = "wakeup-alarm-ringing"
    private const val NOTIFICATION_ID = 0x5A11
    /**
     * How long one ring lasts before it counts as missed. The app arms a
     * re-ring every 5 minutes (RE_RING_INTERVAL_MINUTES in JS), which starts
     * it again, so a missed alarm rings 3 min, pauses 2, rings again... until
     * the mission is done. Also keeps a forgotten alarm from draining the battery.
     */
    private const val MAX_RING_MS = 3 * 60_000L
    /** Raise the alarm volume to at least this fraction of max while ringing; restored afterwards. */
    private const val MIN_VOLUME_FRACTION = 0.7
    /** Then louder by about a tenth of max every 30 seconds, up to max. */
    private const val LOUDER_EVERY_MS = 30_000L
    private const val LOUDER_STEP_FRACTION = 0.1
    private val VIBRATION_PATTERN = longArrayOf(0, 800, 600)

    @Volatile
    var ringingWakeupId: String? = null
      private set

    /**
     * Use fromBackground = true from the alarm receiver. From the app UI a
     * plain startService is used, which can be stopped again immediately
     * without the "did not call startForeground" crash.
     */
    fun start(context: Context, wakeupId: String, title: String, body: String, fromBackground: Boolean) {
      val intent = Intent(context, AlarmService::class.java)
        .setAction(ACTION_START)
        .putExtra(EXTRA_WAKEUP_ID, wakeupId)
        .putExtra(EXTRA_TITLE, title)
        .putExtra(EXTRA_BODY, body)
      if (!fromBackground) {
        try {
          context.startService(intent)
          return
        } catch (e: IllegalStateException) {
          // App is not in the foreground after all.
        }
      }
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
      } catch (e: IllegalStateException) {
        // Android 12+ (ForegroundServiceStartNotAllowedException): e.g. a
        // headless push task whose short start window has closed. An
        // alarm-clock broadcast is always allowed to start the service, so
        // ring through AlarmReceiver a moment from now instead.
        if (fromBackground) throw e
        Log.w(TAG, "Background start refused, ringing via an immediate alarm", e)
        AlarmScheduler.schedule(
          context,
          AlarmSpec("ring-now:$wakeupId", wakeupId, System.currentTimeMillis() + 1_000L, title, body),
        )
      }
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, AlarmService::class.java))
    }
  }

  private val handler = Handler(Looper.getMainLooper())
  private val timeout = Runnable { stopSelf() }
  private val louder = object : Runnable {
    override fun run() {
      if (raiseVolumeStep()) handler.postDelayed(this, LOUDER_EVERY_MS)
    }
  }
  private var player: MediaPlayer? = null
  private var vibrator: Vibrator? = null
  private var wakeLock: PowerManager.WakeLock? = null
  private var focusRequest: AudioFocusRequest? = null
  private var volumeToRestore: Int? = null

  private val alarmAttributes: AudioAttributes =
    AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_ALARM)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val wakeupId = intent?.getStringExtra(EXTRA_WAKEUP_ID)
    val title = intent?.getStringExtra(EXTRA_TITLE).orEmpty()
    val body = intent?.getStringExtra(EXTRA_BODY).orEmpty()

    // Always enter the foreground first: required after startForegroundService.
    goForeground(buildNotification(title, body))
    if (wakeupId == null) {
      stopSelf()
      return START_NOT_STICKY
    }

    ringingWakeupId = wakeupId
    if (wakeLock == null) acquireWakeLock()
    if (player == null) startSound()
    if (vibrator == null) startVibration()
    handler.removeCallbacks(timeout)
    handler.postDelayed(timeout, MAX_RING_MS)
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    handler.removeCallbacks(timeout)
    handler.removeCallbacks(louder)
    ringingWakeupId = null
    player?.run {
      try {
        stop()
      } catch (e: IllegalStateException) {
        // Never started.
      }
      release()
    }
    player = null
    vibrator?.cancel()
    vibrator = null
    val audio = getSystemService(AudioManager::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      focusRequest?.let { audio.abandonAudioFocusRequest(it) }
    }
    volumeToRestore?.let {
      try {
        audio.setStreamVolume(AudioManager.STREAM_ALARM, it, 0)
      } catch (e: SecurityException) {
        // Do Not Disturb blocks volume changes; leave it.
      }
    }
    wakeLock?.takeIf { it.isHeld }?.release()
    wakeLock = null
    @Suppress("DEPRECATION")
    stopForeground(true)
    super.onDestroy()
  }

  private fun goForeground(notification: Notification) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun buildNotification(title: String, body: String): Notification {
    val open = AlarmScheduler.launchPendingIntent(this)
    val builder =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        ensureChannel()
        Notification.Builder(this, CHANNEL_ID)
      } else {
        @Suppress("DEPRECATION")
        Notification.Builder(this).setPriority(Notification.PRIORITY_MAX)
      }
    builder
      .setSmallIcon(notificationIcon())
      .setContentTitle(title.ifEmpty { "Time to wake up" })
      .setContentText(body.ifEmpty { "Open the app to check in." })
      .setCategory(Notification.CATEGORY_ALARM)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setShowWhen(true)
      .setContentIntent(open)
      .setFullScreenIntent(open, true)
      .addAction(Notification.Action.Builder(null as Icon?, "Open to check in", open).build())
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    }
    return builder.build()
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val channel = NotificationChannel(CHANNEL_ID, "Ringing alarm", NotificationManager.IMPORTANCE_HIGH).apply {
      description = "Shown while a wake-up alarm is ringing."
      // The service plays the sound and vibration itself.
      setSound(null, null)
      enableVibration(false)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      setBypassDnd(true)
    }
    getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
  }

  @Suppress("DiscouragedApi")
  private fun notificationIcon(): Int =
    resources.getIdentifier("notification_icon", "drawable", packageName).takeIf { it != 0 }
      ?: applicationInfo.icon

  private fun acquireWakeLock() {
    wakeLock = getSystemService(PowerManager::class.java)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "wakeup11:alarm")
      .apply { acquire(MAX_RING_MS + 60_000L) }
  }

  @Suppress("DiscouragedApi")
  private fun bundledSoundUri(): Uri? {
    // alarm.wav is copied to res/raw by the expo-notifications config plugin (app.json).
    val id = resources.getIdentifier("alarm", "raw", packageName)
    return if (id != 0) Uri.parse("android.resource://$packageName/$id") else null
  }

  private fun createPlayer(uri: Uri?): MediaPlayer? {
    uri ?: return null
    val mediaPlayer = MediaPlayer()
    return try {
      mediaPlayer.setAudioAttributes(alarmAttributes)
      mediaPlayer.setDataSource(this, uri)
      mediaPlayer.isLooping = true
      mediaPlayer.prepare()
      mediaPlayer
    } catch (e: Exception) {
      Log.w(TAG, "Could not play $uri", e)
      mediaPlayer.release()
      null
    }
  }

  private fun startSound() {
    val audio = getSystemService(AudioManager::class.java)
    val max = audio.getStreamMaxVolume(AudioManager.STREAM_ALARM)
    val current = audio.getStreamVolume(AudioManager.STREAM_ALARM)
    val floor = ceil(max * MIN_VOLUME_FRACTION).toInt()
    if (current < floor) {
      try {
        audio.setStreamVolume(AudioManager.STREAM_ALARM, floor, 0)
        volumeToRestore = current
      } catch (e: SecurityException) {
        Log.w(TAG, "Could not raise the alarm volume", e)
      }
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      focusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(alarmAttributes)
        .build()
        .also { audio.requestAudioFocus(it) }
    }

    player = (createPlayer(bundledSoundUri()) ?: createPlayer(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)))
      ?.also { it.start() }
    handler.removeCallbacks(louder)
    handler.postDelayed(louder, LOUDER_EVERY_MS)
  }

  /** One step louder on the alarm stream. Returns false once at max (or blocked), to stop ramping. */
  private fun raiseVolumeStep(): Boolean {
    val audio = getSystemService(AudioManager::class.java)
    val max = audio.getStreamMaxVolume(AudioManager.STREAM_ALARM)
    val current = audio.getStreamVolume(AudioManager.STREAM_ALARM)
    if (current >= max) return false
    val next = minOf(max, current + maxOf(1, ceil(max * LOUDER_STEP_FRACTION).toInt()))
    return try {
      // Remember the person's own volume the first time we change it.
      if (volumeToRestore == null) volumeToRestore = current
      audio.setStreamVolume(AudioManager.STREAM_ALARM, next, 0)
      next < max
    } catch (e: SecurityException) {
      Log.w(TAG, "Could not raise the alarm volume", e)
      false
    }
  }

  private fun startVibration() {
    val device =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        getSystemService(VibratorManager::class.java).defaultVibrator
      } else {
        @Suppress("DEPRECATION")
        getSystemService(Vibrator::class.java)
      }
    if (!device.hasVibrator()) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      @Suppress("DEPRECATION")
      device.vibrate(VibrationEffect.createWaveform(VIBRATION_PATTERN, 0), alarmAttributes)
    } else {
      @Suppress("DEPRECATION")
      device.vibrate(VIBRATION_PATTERN, 0)
    }
    vibrator = device
  }
}
