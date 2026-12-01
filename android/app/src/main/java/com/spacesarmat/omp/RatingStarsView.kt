package com.spacesarmat.omp

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.util.AttributeSet
import android.view.View
import com.yandex.mobile.ads.nativeads.Rating
import kotlin.math.cos
import kotlin.math.sin

/**
 * The Yandex SDK hands the star rating over as the `Rating` interface, not as a View, so XML cannot
 * inflate it: `LayoutInflater` refuses such a tag and the whole native card crashes. This is our own
 * five-star view that implements the interface, so `NativeAdViewBinder.setRatingView` accepts it and
 * fills it in. An ad without a rating leaves it empty, so no stars appear.
 */
class RatingStarsView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0,
) : View(context, attrs, defStyleAttr), Rating {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private var stars = 0f

    override fun getRating(): Float = stars

    override fun setRating(value: Float) {
        val next = if (value.isNaN() || value.isInfinite()) 0f else value.coerceIn(0f, 5f)
        if (next == stars) return
        stars = next
        requestLayout()
        invalidate()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val box = starSize()
        val wanted = if (stars > 0f) box * 5 + gapSize() * 4 else 0
        setMeasuredDimension(resolveSize(wanted, widthMeasureSpec), resolveSize(box, heightMeasureSpec))
    }

    override fun onDraw(canvas: Canvas) {
        if (stars <= 0f || width <= 0 || height <= 0) return
        paint.style = Paint.Style.FILL
        paint.color = COLOR_EMPTY
        for (index in 0 until 5) canvas.drawPath(starPath(index), paint)
        paint.color = COLOR_FILLED
        canvas.save()
        canvas.clipRect(0f, 0f, width * (stars / 5f), height.toFloat())
        for (index in 0 until 5) canvas.drawPath(starPath(index), paint)
        canvas.restore()
    }

    private fun starSize(): Int = (STAR_DP * resources.displayMetrics.density).toInt()

    private fun gapSize(): Int = (GAP_DP * resources.displayMetrics.density).toInt()

    /** One star of the row, point up, inside the view bounds. */
    private fun starPath(index: Int): Path {
        val size = starSize().toFloat()
        val outer = size / 2f
        val inner = outer * 0.45f
        val centerX = index * (size + gapSize()) + outer
        val centerY = height / 2f
        val path = Path()
        for (point in 0 until 10) {
            val radius = if (point % 2 == 0) outer else inner
            val angle = -Math.PI / 2 + point * Math.PI / 5
            val x = (centerX + radius * cos(angle)).toFloat()
            val y = (centerY + radius * sin(angle)).toFloat()
            if (point == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        path.close()
        return path
    }

    private companion object {
        const val STAR_DP = 13f
        const val GAP_DP = 2f
        const val COLOR_FILLED = 0xFFE7B15A.toInt()
        const val COLOR_EMPTY = 0xFF3A3D44.toInt()
    }
}
