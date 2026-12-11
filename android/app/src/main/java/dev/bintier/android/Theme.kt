package dev.bintier.android

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Google 风格的浅色主题：浅灰底、白色大圆角卡片、蓝色主色。
 *
 * 刻意不跟随系统深色：Google 系应用在浅色下辨识度最高，先把一套做扎实。
 */
val Bg = Color(0xFFF7F8FA)
val Surface = Color(0xFFFFFFFF)
val TextPrimary = Color(0xFF1F1F1F)
val TextSecondary = Color(0xFF5F6368)
val Divider = Color(0xFFE8EAED)
val Accent = Color(0xFF1A73E8)
val AccentSoft = Color(0xFFD3E3FD)
val OkGreen = Color(0xFF1E8E3E)

/** 图标圆底色：Google 用低饱和的色块托住单色图标。 */
object Tints {
    val blue = Color(0xFFD7E6FF) to Color(0xFF1A73E8)
    val green = Color(0xFFDDF3E4) to Color(0xFF1E8E3E)
    val purple = Color(0xFFEADDFF) to Color(0xFF6750A4)
    val orange = Color(0xFFFDE3D1) to Color(0xFFB26A2A)

    fun of(name: String): Pair<Color, Color> {
        val palettes = listOf(blue, green, purple, orange)
        return palettes[(name.hashCode() and Int.MAX_VALUE) % palettes.size]
    }
}

private val Colors = lightColorScheme(
    primary = Accent,
    onPrimary = Color.White,
    primaryContainer = AccentSoft,
    onPrimaryContainer = Color(0xFF041E49),
    secondary = TextSecondary,
    onSecondary = Color.White,
    background = Bg,
    onBackground = TextPrimary,
    surface = Surface,
    onSurface = TextPrimary,
    surfaceVariant = Color(0xFFF1F3F4),
    onSurfaceVariant = TextSecondary,
    outline = Divider,
    error = Color(0xFFB3261E),
)

private val AppShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(20.dp),
    large = RoundedCornerShape(28.dp),
    extraLarge = RoundedCornerShape(32.dp),
)

private val AppTypography = Typography(
    headlineMedium = TextStyle(fontSize = 26.sp, fontWeight = FontWeight.Normal, letterSpacing = 0.sp),
    titleLarge = TextStyle(fontSize = 20.sp, fontWeight = FontWeight.Medium),
    titleMedium = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.Medium),
    bodyLarge = TextStyle(fontSize = 15.sp),
    bodyMedium = TextStyle(fontSize = 14.sp),
    bodySmall = TextStyle(fontSize = 12.sp),
    labelLarge = TextStyle(fontSize = 15.sp, fontWeight = FontWeight.Medium),
)

@Composable
fun BinTierTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = Colors,
        shapes = AppShapes,
        typography = AppTypography,
        content = content,
    )
}
