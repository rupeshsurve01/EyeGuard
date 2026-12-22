package com.eyeguard.mobile

import android.graphics.Bitmap
import android.graphics.Matrix
import android.graphics.PixelFormat
import androidx.camera.core.ImageProxy
import androidx.core.graphics.createBitmap
import java.io.Closeable

// Worker-confined. MediaPipe owns and recycles each output when MPImage closes.
// Only the unrotated intermediate can safely be reused across frames.
internal class UprightFrame : Closeable {
    private val rotation = Matrix()
    private var scratch: Bitmap? = null

    fun convert(image: ImageProxy): Bitmap {
        val degrees = image.imageInfo.rotationDegrees
        if (degrees == 0) {
            if (scratch != null) close()
            return image.toBitmap()
        }
        val plane = image.planes.singleOrNull()
        val width = image.width
        val height = image.height
        val source = if (image.format == PixelFormat.RGBA_8888 && plane != null &&
            plane.pixelStride == 4 && plane.rowStride == width * 4 &&
            plane.buffer.limit() >= plane.rowStride * height) {
            val buffer = scratch?.takeIf { it.width == width && it.height == height }
                ?: createBitmap(width, height, Bitmap.Config.ARGB_8888).also {
                    scratch?.recycle()
                    scratch = it
                }
            buffer.copyPixelsFromBuffer(plane.buffer.duplicate().apply { rewind() })
            buffer
        } else {
            // CameraX handles row padding and non-standard layouts.
            image.toBitmap()
        }
        rotation.setRotate(degrees.toFloat())
        return Bitmap.createBitmap(source, 0, 0, width, height, rotation, false).also {
            if (it === source) scratch = null
            else if (source !== scratch) source.recycle()
        }
    }

    override fun close() {
        scratch?.recycle()
        scratch = null
    }
}
