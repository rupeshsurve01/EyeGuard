package com.eyeguard.mobile

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Rect
import androidx.core.graphics.createBitmap
import java.io.Closeable

// Runs after rotation on the analysis stream only. MPImage owns the returned bitmap.
internal class LowLightFrame : Closeable {
    private val probe = createBitmap(32, 24)
    private val canvas = Canvas(probe)
    private val target = Rect(0, 0, probe.width, probe.height)
    private val source = Rect()
    private val sample = IntArray(probe.width * probe.height)
    private var pixels = IntArray(0)
    private var filter = LowLight()
    private var width = 0
    private var height = 0
    private var rotation = -1
    val lighting get() = filter.lighting

    fun track(t: Long, x1: Float, y1: Float, x2: Float, y2: Float) =
        filter.track(t, x1, y1, x2, y2)

    fun prepare(input: Bitmap, t: Long, degrees: Int): Bitmap {
        if (width != input.width || height != input.height || rotation != degrees) {
            width = input.width
            height = input.height
            rotation = degrees
            filter = LowLight()
        }
        if (!filter.needsSample(t) && lighting != Lighting.ENHANCED) return input
        val area = filter.region(t, width, height)
        if (filter.needsSample(t)) {
            source.set(area.left, area.top, area.right, area.bottom)
            canvas.drawBitmap(input, source, target, null)
            probe.getPixels(sample, 0, probe.width, 0, 0, probe.width, probe.height)
            filter.measure(t, sample)
        }
        if (lighting != Lighting.ENHANCED) return input

        if (pixels.size < width * height) pixels = IntArray(width * height)
        input.getPixels(pixels, 0, width, 0, 0, width, height)
        filter.correct(pixels, width, height, area)
        val output = if (input.isMutable) input else createBitmap(width, height)
        output.setPixels(pixels, 0, width, 0, 0, width, height)
        if (output !== input) input.recycle()
        return output
    }

    override fun close() {
        canvas.setBitmap(null)
        probe.recycle()
        pixels = IntArray(0)
    }
}
