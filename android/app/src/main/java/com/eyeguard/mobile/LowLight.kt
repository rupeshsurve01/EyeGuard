package com.eyeguard.mobile

import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.pow
import kotlin.math.roundToInt

internal enum class Lighting { NORMAL, ENHANCED, TOO_DARK }

internal data class LightRegion(val left: Int, val top: Int, val right: Int, val bottom: Int)

// One instance per camera worker. Meter the raw eye area, never the corrected pixels.
internal class LowLight {
    private var lastCheck = -1L
    private var lastFace = -1L
    private var eyeX = 0f
    private var eyeY = 0f
    private var span = 0f
    private var brightness = -1.0
    private val histogram = IntArray(256)
    private val curve = IntArray(256)
    private var previousRow = IntArray(0)
    var lighting = Lighting.NORMAL
        private set

    fun track(t: Long, x1: Float, y1: Float, x2: Float, y2: Float) {
        if (x1 !in 0f..1f || x2 !in 0f..1f || y1 !in 0f..1f || y2 !in 0f..1f) return
        eyeX = (x1 + x2) * .5f
        eyeY = (y1 + y2) * .5f
        span = (abs(x1 - x2) * 1.15f).coerceIn(.08f, .8f)
        lastFace = t
    }

    fun region(t: Long, width: Int, height: Int): LightRegion {
        val tracked = lastFace >= 0 && t - lastFace in 0..1000
        val w = (width * if (tracked) span else .4f).roundToInt().coerceIn(1, width)
        val h = (if (tracked) w * .65f else height * .5f).roundToInt().coerceIn(1, height)
        val x = ((if (tracked) eyeX else .5f) * width - w * .5f).roundToInt().coerceIn(0, width - w)
        val y = ((if (tracked) eyeY else .45f) * height - h * .5f).roundToInt().coerceIn(0, height - h)
        return LightRegion(x, y, x + w, y + h)
    }

    fun needsSample(t: Long) = lastCheck < 0 || t - lastCheck !in 0..349

    fun measure(t: Long, sample: IntArray) {
        histogram.fill(0)
        for (pixel in sample) {
            val luma = (54 * red(pixel) + 183 * green(pixel) + 19 * blue(pixel) + 128) shr 8
            histogram[luma]++
        }
        var median = 0
        var remaining = sample.size / 2
        while (remaining >= histogram[median]) remaining -= histogram[median++]

        // Match desktop's 0–255 brightness scale. React immediately to black frames.
        brightness = if (brightness < 13 || median < 13 || t - lastCheck !in 0..1000) {
            median.toDouble()
        } else .4 * brightness + .6 * median
        lastCheck = t
        lighting = when {
            brightness < 13 -> Lighting.TOO_DARK
            brightness >= 85 / 1.05 -> Lighting.NORMAL
            else -> Lighting.ENHANCED
        }
        if (lighting != Lighting.ENHANCED) return

        // Lift shadows towards 85, cap gain at 2.4 and keep white at 255.
        val target = minOf(85.0, brightness * 2.4)
        val gamma = ln(target / 255) / ln(brightness / 255)
        for (i in curve.indices) {
            curve[i] = minOf(i * 2.4, 255 * (i / 255.0).pow(gamma)).roundToInt()
        }
    }

    fun correct(pixels: IntArray, width: Int, height: Int, area: LightRegion) {
        if (lighting != Lighting.ENHANCED) return
        if (brightness < 60) smoothShadows(pixels, width, height, area)
        val lut = curve
        for (i in 0 until width * height) {
            val p = pixels[i]
            pixels[i] = (p and -0x1000000) or (lut[red(p)] shl 16) or
                (lut[green(p)] shl 8) or lut[blue(p)]
        }
    }

    // Only blend similar neighbours inside the metered patch. Keep the original
    // upper row and left pixel so the filter never smears across the frame or time.
    private fun smoothShadows(pixels: IntArray, width: Int, height: Int, area: LightRegion) {
        val left = maxOf(1, area.left)
        val right = minOf(width - 1, area.right)
        val top = maxOf(1, area.top)
        val bottom = minOf(height - 1, area.bottom)
        if (left >= right || top >= bottom) return
        if (previousRow.size < width) previousRow = IntArray(width)
        val row = previousRow
        val start = (top - 1) * width
        pixels.copyInto(row, left, start + left, start + right)
        for (y in top until bottom) {
            var prev = pixels[y * width + left - 1]
            for (x in left until right) {
                val i = y * width + x
                val p = pixels[i]
                if (green(p) < 96) {
                    val a = similar(p, prev)
                    val b = similar(p, pixels[i+1])
                    val c = similar(p, row[x])
                    val d = similar(p, pixels[i+width])
                    val r = (4 * red(p) + red(a) + red(b) + red(c) + red(d) + 4) shr 3
                    val g = (4 * green(p) + green(a) + green(b) + green(c) + green(d) + 4) shr 3
                    val v = (4 * blue(p) + blue(a) + blue(b) + blue(c) + blue(d) + 4) shr 3
                    pixels[i] = (p and -0x1000000) or (r shl 16) or (g shl 8) or v
                }
                row[x] = p
                prev = p
            }
        }
    }

    private fun similar(p: Int, q: Int) =
        if (abs(red(p) - red(q)) <= 12 && abs(green(p) - green(q)) <= 12 &&
            abs(blue(p) - blue(q)) <= 12) q else p

    private fun red(p: Int) = (p ushr 16) and 255
    private fun green(p: Int) = (p ushr 8) and 255
    private fun blue(p: Int) = p and 255
}
