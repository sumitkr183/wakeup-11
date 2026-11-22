package expo.modules.wakeupmissions

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Log
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Reads the microphone on a background thread and reports, about 15 times a
 * second, the loudness and the pitch of the sound (YIN algorithm).
 *
 * Nothing is recorded or stored: each 64 ms frame is analysed and dropped.
 */
class PitchListener(private val onFrame: (Map<String, Any>) -> Unit) {
  @Volatile private var running = false
  private var thread: Thread? = null

  fun start() {
    if (running) return
    running = true
    thread = Thread({ loop() }, "WakeupPitch").apply { start() }
  }

  fun stop() {
    running = false
    thread?.join(500)
    thread = null
  }

  // RECORD_AUDIO is requested from JS before start() is called.
  @SuppressLint("MissingPermission")
  private fun loop() {
    val minBuffer = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    val recorder = try {
      AudioRecord(
        // VOICE_RECOGNITION turns off automatic gain, so loudness thresholds stay meaningful.
        MediaRecorder.AudioSource.VOICE_RECOGNITION,
        SAMPLE_RATE,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
        max(minBuffer, FRAME_SIZE * 4),
      )
    } catch (error: Exception) {
      Log.w(TAG, "Could not open the microphone", error)
      onFrame(mapOf("error" to "mic_unavailable"))
      running = false
      return
    }

    if (recorder.state != AudioRecord.STATE_INITIALIZED) {
      recorder.release()
      onFrame(mapOf("error" to "mic_unavailable"))
      running = false
      return
    }

    val shorts = ShortArray(FRAME_SIZE)
    val samples = FloatArray(FRAME_SIZE)
    val yin = FloatArray(FRAME_SIZE / 2)

    try {
      recorder.startRecording()
      while (running) {
        var read = 0
        while (read < FRAME_SIZE && running) {
          val count = recorder.read(shorts, read, FRAME_SIZE - read)
          if (count <= 0) break
          read += count
        }
        if (read < FRAME_SIZE) continue

        var sumSquares = 0.0
        for (i in 0 until FRAME_SIZE) {
          val value = shorts[i] / 32768f
          samples[i] = value
          sumSquares += value * value
        }
        val rms = sqrt(sumSquares / FRAME_SIZE)
        val (hz, clarity) = detectPitch(samples, yin)
        onFrame(mapOf("hz" to hz, "clarity" to clarity, "rms" to rms))
      }
    } catch (error: Exception) {
      Log.w(TAG, "Microphone read failed", error)
      onFrame(mapOf("error" to "mic_unavailable"))
    } finally {
      try {
        recorder.stop()
      } catch (_: IllegalStateException) {
      }
      recorder.release()
      running = false
    }
  }

  /**
   * YIN pitch detection (de Cheveigné & Kawahara, 2002).
   * Returns the pitch in Hz (0 when there's no clear note) and a clarity score
   * from 0 to 1: singing or humming scores high, speech consonants and noise low.
   */
  private fun detectPitch(samples: FloatArray, yin: FloatArray): Pair<Double, Double> {
    val half = yin.size
    val minTau = SAMPLE_RATE / MAX_HZ
    val maxTau = min(half - 2, SAMPLE_RATE / MIN_HZ)

    // Difference function.
    yin[0] = 0f
    for (tau in 1 until half) {
      var sum = 0f
      for (i in 0 until half) {
        val delta = samples[i] - samples[i + tau]
        sum += delta * delta
      }
      yin[tau] = sum
    }

    // Cumulative mean normalized difference.
    yin[0] = 1f
    var runningSum = 0f
    for (tau in 1 until half) {
      runningSum += yin[tau]
      yin[tau] = if (runningSum == 0f) 1f else yin[tau] * tau / runningSum
    }

    // First dip under the threshold, then walk down to its bottom.
    var tau = -1
    var t = minTau
    while (t <= maxTau) {
      if (yin[t] < THRESHOLD) {
        while (t + 1 <= maxTau && yin[t + 1] < yin[t]) t++
        tau = t
        break
      }
      t++
    }
    if (tau == -1) {
      // No clear note: report the best guess with its (low) clarity.
      var best = minTau
      for (i in minTau..maxTau) if (yin[i] < yin[best]) best = i
      return Pair(0.0, (1.0 - yin[best]).coerceIn(0.0, 1.0))
    }

    // Parabolic interpolation for sub-sample accuracy.
    val betterTau = if (tau in 1 until half - 1) {
      val s0 = yin[tau - 1]
      val s1 = yin[tau]
      val s2 = yin[tau + 1]
      val denominator = 2f * (2f * s1 - s2 - s0)
      if (denominator == 0f) tau.toFloat() else tau + (s2 - s0) / denominator
    } else {
      tau.toFloat()
    }

    return Pair(SAMPLE_RATE / betterTau.toDouble(), (1.0 - yin[tau]).coerceIn(0.0, 1.0))
  }

  companion object {
    private const val TAG = "WakeupPitch"
    private const val SAMPLE_RATE = 16_000
    /** 64 ms frames: long enough for the lowest voices (two periods at 70 Hz). */
    private const val FRAME_SIZE = 1024
    private const val MIN_HZ = 70
    private const val MAX_HZ = 1100
    private const val THRESHOLD = 0.15f
  }
}
