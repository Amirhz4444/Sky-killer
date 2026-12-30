package com.example.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp

private val CockpitColorScheme = darkColorScheme(
    primary = HudCyan,
    onPrimary = CockpitVoid,
    primaryContainer = CockpitDeep,
    onPrimaryContainer = TextPrimary,
    secondary = AfterburnerAmber,
    onSecondary = CockpitVoid,
    secondaryContainer = CockpitSurfaceSolid,
    onSecondaryContainer = AfterburnerAmber,
    tertiary = ShieldEmerald,
    onTertiary = CockpitVoid,
    error = HostileCrimson,
    onError = TextPrimary,
    background = CockpitVoid,
    onBackground = TextPrimary,
    surface = CockpitSurfaceSolid,
    onSurface = TextPrimary,
    surfaceVariant = CockpitDeep,
    onSurfaceVariant = TextSecondary,
    outline = CockpitBorder,
)

private val CockpitShapes = Shapes(
    small = RoundedCornerShape(8.dp),
    medium = RoundedCornerShape(14.dp),
    large = RoundedCornerShape(20.dp),
)

@Composable
fun AsemanTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = CockpitColorScheme,
        typography = AppTypography,
        shapes = CockpitShapes,
        content = content,
    )
}
