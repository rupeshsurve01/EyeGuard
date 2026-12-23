package com.eyeguard.mobile

import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.max
import kotlin.math.min

// Forward axis of MediaPipe's column-major transform, also used for distance.
internal fun headPitch(pose: FloatArray?): Float? {
    if (pose == null || pose.size != 16) return null
    val y = pose[9]
    val z = pose[10]
    if (!y.isFinite() || !z.isFinite() || (y == 0f && z == 0f)) return null
    return atan2(y, z)
}

private fun Eyes.riseFrom(rest: Eyes) = min(left - rest.left, right - rest.right)
private fun Eyes.recoveredFrom(rest: Eyes, fraction: Float) =
    leftGap >= rest.leftGap * fraction && rightGap >= rest.rightGap * fraction

// Session-local, camera-worker only. Keep recent measurements, never images.
internal class BlinkDetector {
    private data class Sample(val time: Long, val eyes: Eyes, val pitch: Float?)
    private val recent = ArrayDeque<Sample>()
    private var referencePitch: Float? = null
    private var baseline: Eyes? = null
    private var closedAt: Long? = null
    private var strong = false
    private var lastBlink: Long? = null

    fun reset(clearCooldown: Boolean = false) {
        if (clearCooldown) lastBlink = null
        referencePitch = null
        baseline = null
        closedAt = null
        recent.clear()
    }

    // A raised head can look partly closed at rest. Only trust that position
    // after three consistent frames with enough visible separation in both eyes.
    private fun settled(now: Sample): Boolean {
        if (now.pitch == null || recent.size < 2) return false
        val first = recent[recent.size - 2]
        if (now.time - first.time < 30) return false
        val rest = now.eyes
        fun stable(s: Sample): Boolean {
            val e = s.eyes
            return s.pitch != null && abs(now.pitch - s.pitch) <= .035f &&
                min(e.leftGap, e.rightGap) >= .065f && max(e.left, e.right) <= .92f &&
                abs(e.leftGap - rest.leftGap) <= rest.leftGap * .12f &&
                abs(e.rightGap - rest.rightGap) <= rest.rightGap * .12f &&
                abs(e.left - rest.left) <= .07f && abs(e.right - rest.right) <= .07f
        }
        return stable(first) && stable(recent.last()) && stable(now)
    }

    fun update(t: Long, eyes: Eyes, pitch: Float?, profile: BlinkProfile?): Boolean {
        val now = Sample(t, eyes, pitch)
        val previous = recent.lastOrNull()
        val anchor = referencePitch
        // Compare against the original pose as well as the previous frame so
        // a gradual nod cannot complete a closure from a different angle.
        if (previous != null) {
            val changed = if (pitch == null || previous.pitch == null || anchor == null)
                pitch != previous.pitch
            else abs(pitch - previous.pitch) > .06f || abs(pitch - anchor) >= .10f
            if (changed) reset()
        }
        if (recent.isEmpty()) referencePitch = pitch
        while (recent.isNotEmpty() && t - recent.first().time > 550) recent.removeFirst()
        val ref = baseline
        if (ref == null) {
            if ((max(eyes.left, eyes.right) < .30f && min(eyes.leftGap, eyes.rightGap) >= .065f) ||
                profile?.atRest(eyes) == true || settled(now)) {
                baseline = eyes
                recent.clear()
            }
            recent.addLast(now)
            return false
        }

        val gapRatio = max(eyes.leftGap / ref.leftGap, eyes.rightGap / ref.rightGap)
        val score = min(eyes.left, eyes.right)
        val rise = eyes.riseFrom(ref)
        val elevated = max(ref.left, ref.right) >= .30f
        val tiny = min(ref.leftGap, ref.rightGap) < .08f
        val deep = gapRatio < .54f && score >= .22f &&
            (rise >= (if (tiny) .16f else .10f) ||
                (max(ref.left, ref.right) > .85f && rise >= .07f))
        val supported = deep || profile?.supports(ref, eyes) == true
        val closed = supported || (score >= .55f && !elevated && !tiny)
        val scoresAtRest = if (elevated) {
            eyes.left <= ref.left + .06f && eyes.right <= ref.right + .06f
        } else max(eyes.left, eyes.right) < .35f
        val open = eyes.recoveredFrom(ref, .80f) && (scoresAtRest || profile?.atRest(eyes) == true)

        if (closedAt == null && closed) {
            closedAt = t
            strong = supported || score >= .75f
        }
        val start = closedAt
        if (start != null && t - start > 650) {
            reset()
            return false
        }

        val dip = if (open || (start != null && eyes.recoveredFrom(ref, .65f)))
            fastDip(now, open) else null
        if (dip != null || (start != null && open)) {
            // Consume even rejected bounces so the same movement can't count later.
            closedAt = null
            recent.clear()
            recent.addLast(now)
            if (dip == null && start != null && t - start < (if (strong) 12 else 25)) return false
            val last = lastBlink
            if (last != null && t - last < 200 &&
                (t - last < 120 || dip == null || dip - last < 60)) return false
            lastBlink = t
            return true
        }
        if (open && start == null) {
            fun smooth(a: Float, b: Float) = a * .9f + b * .1f
            baseline = Eyes(smooth(ref.left, eyes.left), smooth(ref.right, eyes.right),
                smooth(ref.leftGap, eyes.leftGap), smooth(ref.rightGap, eyes.rightGap))
        }
        recent.addLast(now)
        return false
    }

    // A quick blink can leave just one weak sample. Compare it to BOTH sides
    // of the dip, requiring the two eyes to narrow and the two scores to rise.
    private fun dipAgainst(dip: Eyes, rest: Eyes): Boolean {
        val small = min(rest.leftGap, rest.rightGap) < .08f
        val drop = if (small) .020f else .025f
        return min(rest.leftGap, rest.rightGap) >= .065f &&
            dip.riseFrom(rest) >= (if (small) .16f else .132f) &&
            rest.leftGap - dip.leftGap >= max(drop, rest.leftGap * .24f) &&
            rest.rightGap - dip.rightGap >= max(drop, rest.rightGap * .24f)
    }

    private fun strongDip(dip: Eyes, rest: Eyes) =
        max(rest.left, rest.right) <= .80f && dip.riseFrom(rest) >= .20f &&
            dip.leftGap <= rest.leftGap * .55f && dip.rightGap <= rest.rightGap * .55f

    // A score peak can lead or lag the smallest gap by one frame. Keep both
    // scores together and both gaps together so alternating winks cannot pair.
    private fun adjacent(a: Sample, b: Sample): Eyes? {
        if (b.time - a.time > 45 ||
            (a.pitch != null && b.pitch != null && abs(a.pitch - b.pitch) > .04f)) return null
        val x = a.eyes
        val y = b.eyes
        return when {
            x.left > y.left && x.right > y.right && x.leftGap > y.leftGap && x.rightGap > y.rightGap ->
                y.copy(left = x.left, right = x.right)
            y.left > x.left && y.right > x.right && y.leftGap > x.leftGap && y.rightGap > x.rightGap ->
                x.copy(left = y.left, right = y.right)
            else -> null
        }
    }

    private fun fastDip(after: Sample, open: Boolean): Long? {
        var newer = after
        var peak: Eyes? = null
        var peakTime = 0L
        var low = after.pitch ?: 0f
        var high = low
        var sparse = false
        for (i in recent.lastIndex downTo 0) {
            val sample = recent[i]
            val dt = newer.time - sample.time
            if (dt !in 12..150) break
            sample.pitch?.let {
                low = min(low, it)
                high = max(high, it)
            }
            if (high - low > .06f) break
            sparse = sparse || dt >= 65
            val before = sample.eyes
            val end = after.eyes
            val age = after.time - sample.time
            if (age <= 220 && dt <= 110) {
                if (peak != null && dipAgainst(peak, before)) {
                    if ((strongDip(peak, before) && strongDip(peak, end)) ||
                        (open && before.recoveredFrom(end, .82f) && end.recoveredFrom(before, .82f)))
                        return peakTime
                }
                if (age <= 140 && peak == null) {
                    if (dipAgainst(before, end)) {
                        peak = before
                        peakTime = sample.time
                    } else if (newer !== after &&
                        max(before.riseFrom(end), newer.eyes.riseFrom(end)) >= .132f) {
                        val pair = adjacent(sample, newer)
                        if (pair != null && dipAgainst(pair, end)) {
                            peak = pair
                            peakTime = sample.time
                        }
                    }
                }
            } else peak = null

            // At low frame rates, allow a slower recovery only after a sharp
            // onset with stable pose. A slow squint must not qualify.
            if (sparse && open && newer !== after && after.pitch != null && high - low <= .05f &&
                sharpOnset(before, newer.eyes) && max(end.left, end.right) < .30f &&
                end.recoveredFrom(before, .82f)) {
                for (j in i + 1..recent.lastIndex) {
                    val dip = recent[j]
                    if (dip.time - sample.time > 350) break
                    if (recovered(before, dip.eyes, end)) return dip.time
                }
            }
            newer = sample
        }
        return null
    }

    private fun sharpOnset(before: Eyes, next: Eyes) =
        min(before.leftGap, before.rightGap) >= .08f && next.riseFrom(before) >= .04f &&
            next.left + next.right - before.left - before.right >= .20f &&
            before.leftGap - next.leftGap >= max(.012f, before.leftGap * .05f) &&
            before.rightGap - next.rightGap >= max(.012f, before.rightGap * .05f)

    private fun recovered(before: Eyes, dip: Eyes, end: Eyes): Boolean {
        val leftDrop = before.leftGap - dip.leftGap
        val rightDrop = before.rightGap - dip.rightGap
        val leftReturn = end.leftGap - dip.leftGap
        val rightReturn = end.rightGap - dip.rightGap
        return dip.riseFrom(before) >= .10f && dip.riseFrom(end) >= .05f &&
            leftDrop >= max(.025f, before.leftGap * .133f) &&
            rightDrop >= max(.025f, before.rightGap * .133f) &&
            leftReturn >= max(.012f, leftDrop * .25f) &&
            rightReturn >= max(.012f, rightDrop * .25f) &&
            leftReturn + rightReturn >= .4f * (leftDrop + rightDrop)
    }
}
