package com.eyeguard.mobile

import org.junit.Assert.*
import org.junit.Test

class LowLightTest {
    private fun gray(value: Int) = (255 shl 24) or (value * 0x010101)
    private fun metered(level: Int) = LowLight().apply { measure(0, intArrayOf(gray(level))) }

    @Test fun brightScenesAndBlackFramesPassThroughUnmodified() {
        for (level in listOf(0, 12, 81, 140, 255)) {
            val filter = metered(level)
            assertEquals(if (level < 13) Lighting.TOO_DARK else Lighting.NORMAL, filter.lighting)
            val original = intArrayOf(gray(15), gray(255), gray(90), 0x12345678)
            val pixels = original.copyOf()
            filter.correct(pixels, 2, 2, filter.region(0, 2, 2))
            assertArrayEquals(original, pixels)
        }
    }

    @Test fun dimEyeRegionWinsOverBrightOutliers() {
        val filter = LowLight()
        filter.measure(0, intArrayOf(gray(50), gray(255), gray(50), gray(255), gray(50)))
        assertEquals(Lighting.ENHANCED, filter.lighting)
        val ramp = IntArray(256) { gray(it) }
        filter.correct(ramp, 256, 1, filter.region(0, 256, 1))
        assertEquals(gray(85), ramp[50])
        assertTrue(ramp[45] - ramp[25] > gray(45) - gray(25))
        assertTrue(ramp[200] < ramp[240])
        assertEquals(gray(255), ramp.last())
    }

    @Test fun toneCurveIsMonotoneAndGainIsBoundedAcrossAllDimLevels() {
        for (level in 13..80) {
            val filter = metered(level)
            assertEquals(Lighting.ENHANCED, filter.lighting)
            val ramp = IntArray(256) { gray(it) }
            filter.correct(ramp, 256, 1, filter.region(0, 256, 1))
            for (i in ramp.indices) {
                val out = ramp[i] and 255
                assertTrue(out >= i && out <= 2.4 * i + .5)
                assertEquals(gray(out), ramp[i])
                if (i > 0) assertTrue(ramp[i] >= ramp[i-1])
            }
        }
    }

    @Test fun meterTimingAndSuddenDarknessRecovery() {
        val filter = LowLight()
        assertTrue(filter.needsSample(0))
        filter.measure(0, intArrayOf(gray(150)))
        assertFalse(filter.needsSample(349))
        assertTrue(filter.needsSample(350))
        filter.measure(350, intArrayOf(gray(8)))
        assertEquals(Lighting.TOO_DARK, filter.lighting)
        filter.measure(700, intArrayOf(gray(40)))
        assertEquals(Lighting.ENHANCED, filter.lighting)
        filter.measure(1050, intArrayOf(gray(170)))
        assertEquals(Lighting.NORMAL, filter.lighting)
        filter.measure(4000, intArrayOf(gray(40)))
        assertEquals(Lighting.ENHANCED, filter.lighting)
    }

    @Test fun meterFollowsEyesAndRecentresAfterTrackingLoss() {
        val filter = LowLight()
        val centre = LightRegion(144, 128, 336, 448)
        assertEquals(centre, filter.region(0, 480, 640))
        filter.track(20, .8f, .01f, .99f, .02f)
        val eyes = filter.region(21, 480, 640)
        assertTrue(eyes.left > 300 && eyes.right <= 480 && eyes.top == 0)
        filter.track(200, Float.NaN, 0f, 0f, 0f)
        assertEquals(eyes, filter.region(1020, 480, 640))
        assertEquals(centre, filter.region(1021, 480, 640))
    }

    @Test fun reducesSmallNoiseOnlyInTheEyePatchAndPreservesSharpEdges() {
        val filter = metered(40)
        val patch = LightRegion(1, 1, 8, 8)
        val image = IntArray(81) { gray(if (it % 9 < 5) 40 else 15) }
        image[0] = gray(48)
        image[3 * 9 + 2] = gray(48)
        filter.correct(image, 9, 9, patch)
        assertTrue(image[3 * 9 + 2] in (image[1] + 1) until image[0])
        for (y in 0..8) {
            assertEquals(image[1], image[9 * y + 4])
            assertEquals(image[8], image[9 * y + 5])
        }
        val next = IntArray(81) { gray(40) }
        filter.correct(next, 9, 9, patch)
        assertTrue(next.all { it == image[1] })
    }

    @Test fun preservesAlphaAndDoesNotSwapColourChannels() {
        val filter = metered(25)
        val pixels = intArrayOf(0x7f14283c, gray(20), gray(40), gray(60))
        filter.correct(pixels, 4, 1, filter.region(0, 4, 1))
        assertEquals(0x7f, pixels[0] ushr 24)
        assertEquals(pixels[1] and 255, pixels[0] ushr 16 and 255)
        assertEquals(pixels[2] and 255, pixels[0] ushr 8 and 255)
        assertEquals(pixels[3] and 255, pixels[0] and 255)
    }
}
