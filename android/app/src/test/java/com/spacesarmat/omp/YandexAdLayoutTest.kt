package com.spacesarmat.omp

import android.view.View
import com.yandex.mobile.ads.nativeads.Rating
import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * `LayoutInflater` needs a tag whose class is a View. The Yandex SDK publishes `Rating` as an interface, and the phone
 * crashed while inflating a native ad card that named it. Every custom tag in our layouts is checked here instead: a
 * device is not needed, and a wrong tag fails the pull request.
 */
class YandexAdLayoutTest {
    private val customTag = Regex("<([a-z][A-Za-z0-9_]*(?:\\.[a-zA-Z0-9_]+)+)[\\s/>]")

    private val layouts: List<File>
        get() {
            val dir = listOf(
                File("src/main/res/layout"),
                File("android/app/src/main/res/layout"),
            ).firstOrNull { it.isDirectory } ?: error("res/layout not found from ${File(".").absolutePath}")
            return dir.listFiles { file: File -> file.extension == "xml" }?.toList().orEmpty()
        }

    @Test
    fun everyCustomLayoutTagIsAView() {
        val seen = mutableListOf<String>()
        for (file in layouts) {
            for (match in customTag.findAll(file.readText())) {
                val name = match.groupValues[1]
                seen += name
                val type = try {
                    // false: an SDK initialiser may touch android.* stubs that a unit test cannot run.
                    Class.forName(name, false, javaClass.classLoader)
                } catch (e: ClassNotFoundException) {
                    fail("${file.name}: $name is not on the classpath")
                    continue
                }
                assertTrue("${file.name}: $name is not a View", View::class.java.isAssignableFrom(type))
            }
        }
        assertTrue("no custom tags found", seen.isNotEmpty())
    }

    @Test
    fun theAdRatingSlotIsAViewThatCarriesTheSdkRating() {
        // NativeAdViewBinder.setRatingView accepts only a View that also implements the SDK Rating contract.
        assertTrue(Rating::class.java.isAssignableFrom(RatingStarsView::class.java))
        assertTrue(View::class.java.isAssignableFrom(RatingStarsView::class.java))
        val cards = layouts.filter { it.name.startsWith("yandex_native") }
        assertTrue("no native ad layouts", cards.isNotEmpty())
        for (file in cards) {
            assertTrue("${file.name}: no rating view", file.readText().contains("com.spacesarmat.omp.RatingStarsView"))
        }
        // A row ad has no space for stars, so its rating slot stays gone even when the SDK fills it in.
        val row = layouts.first { it.name == "yandex_native_row.xml" }.readText()
        val ratingSlot = Regex("<com\\.spacesarmat\\.omp\\.RatingStarsView[\\s\\S]*?/>").find(row)
        assertTrue("row layout: rating slot missing", ratingSlot != null)
        assertTrue("row layout: rating slot must stay gone", ratingSlot!!.value.contains("android:visibility=\"gone\""))
    }
}
