package com.miniairbnb.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val LightColorScheme = lightColorScheme(
    primary = Color(0xFFB43E2A),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFFFFDAD4),
    onPrimaryContainer = Color(0xFF3E0A03),
    secondary = Color(0xFF1F6E58),
    onSecondary = Color(0xFFFFFFFF),
    secondaryContainer = Color(0xFFCFF2E5),
    onSecondaryContainer = Color(0xFF062E22),
    background = Color(0xFFFCFAF8),
    onBackground = Color(0xFF1C1917),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF1C1917),
    surfaceVariant = Color(0xFFF3EFEA),
    onSurfaceVariant = Color(0xFF524B45),
    outline = Color(0xFFD6CFC7),
    error = Color(0xFFBA1A1A),
    onError = Color(0xFFFFFFFF),
    errorContainer = Color(0xFFFFDAD6),
    onErrorContainer = Color(0xFF410002)
)

private val DarkColorScheme = darkColorScheme(
    primary = Color(0xFFFFB4A6),
    onPrimary = Color(0xFF66160A),
    primaryContainer = Color(0xFF8F2919),
    onPrimaryContainer = Color(0xFFFFDAD4),
    secondary = Color(0xFF8BD8BC),
    onSecondary = Color(0xFF003828),
    secondaryContainer = Color(0xFF0A513E),
    onSecondaryContainer = Color(0xFFCFF2E5),
    background = Color(0xFF141210),
    onBackground = Color(0xFFEDE8E3),
    surface = Color(0xFF1C1917),
    onSurface = Color(0xFFEDE8E3),
    surfaceVariant = Color(0xFF2B2623),
    onSurfaceVariant = Color(0xFFC9C0B7),
    outline = Color(0xFF524B45),
    error = Color(0xFFFFB4AB),
    onError = Color(0xFF690005),
    errorContainer = Color(0xFF93000A),
    onErrorContainer = Color(0xFFFFDAD6)
)

private val MiniAirbnbShapes = Shapes(
    small = RoundedCornerShape(8.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(24.dp)
)

private val MiniAirbnbTypography = Typography(
    headlineMedium = TextStyle(
        fontWeight = FontWeight.SemiBold,
        fontSize = 26.sp,
        lineHeight = 32.sp
    ),
    titleMedium = TextStyle(
        fontWeight = FontWeight.SemiBold,
        fontSize = 18.sp,
        lineHeight = 24.sp
    ),
    bodyMedium = TextStyle(
        fontWeight = FontWeight.Normal,
        fontSize = 15.sp,
        lineHeight = 22.sp
    ),
    labelLarge = TextStyle(
        fontWeight = FontWeight.SemiBold,
        fontSize = 14.sp,
        lineHeight = 20.sp
    ),
    labelMedium = TextStyle(
        fontWeight = FontWeight.Medium,
        fontSize = 12.sp,
        lineHeight = 16.sp
    )
)

@Composable
fun MiniAirbnbTheme(darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    // Keep dynamic color disabled so brand tokens and contrast stay predictable across devices.
    val colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme

    MaterialTheme(
        colorScheme = colorScheme,
        typography = MiniAirbnbTypography,
        shapes = MiniAirbnbShapes,
        content = content
    )
}
