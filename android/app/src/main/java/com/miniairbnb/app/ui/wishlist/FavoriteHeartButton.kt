package com.miniairbnb.app.ui.wishlist

import android.content.res.Configuration
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.miniairbnb.app.R
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme

enum class FavoriteHeartButtonStyle {
    ICON_ONLY,
    LABELED
}

@Composable
fun FavoriteHeartButton(
    isFavorited: Boolean,
    onToggle: () -> Unit,
    modifier: Modifier = Modifier,
    isToggling: Boolean = false,
    enabled: Boolean = true,
    style: FavoriteHeartButtonStyle = FavoriteHeartButtonStyle.ICON_ONLY
) {
    val actionDescription = stringResource(
        if (isFavorited) {
            R.string.wishlist_action_remove_from_wishlist
        } else {
            R.string.wishlist_action_save_to_wishlist
        }
    )
    val currentStateDescription = stringResource(
        when {
            isToggling -> R.string.wishlist_state_updating
            isFavorited -> R.string.wishlist_state_saved
            else -> R.string.wishlist_state_not_saved
        }
    )
    val iconTint = if (isFavorited) {
        MaterialTheme.colorScheme.primary
    } else {
        MaterialTheme.colorScheme.onSurface
    }
    val borderColor = if (isFavorited) {
        MaterialTheme.colorScheme.primary
    } else {
        MaterialTheme.colorScheme.outline
    }
    val isInteractive = enabled && !isToggling
    val effectiveIconTint = if (isInteractive) iconTint else iconTint.copy(alpha = 0.38f)

    when (style) {
        FavoriteHeartButtonStyle.ICON_ONLY -> {
            Surface(
                modifier = modifier,
                shape = CircleShape,
                color = MaterialTheme.colorScheme.surface.copy(alpha = 0.94f),
                border = BorderStroke(if (isFavorited) 1.5.dp else 1.dp, borderColor)
            ) {
                IconButton(
                    onClick = onToggle,
                    enabled = isInteractive,
                    modifier = Modifier
                        .sizeIn(minWidth = 48.dp, minHeight = 48.dp)
                        .semantics {
                            contentDescription = actionDescription
                            stateDescription = currentStateDescription
                        }
                ) {
                    FavoriteHeartGraphic(
                        isFavorited = isFavorited,
                        isToggling = isToggling,
                        iconTint = effectiveIconTint,
                        iconSizeDp = 22
                    )
                }
            }
        }

        FavoriteHeartButtonStyle.LABELED -> {
            OutlinedButton(
                onClick = onToggle,
                enabled = isInteractive,
                border = BorderStroke(if (isFavorited) 1.5.dp else 1.dp, borderColor),
                colors = ButtonDefaults.outlinedButtonColors(
                    containerColor = MaterialTheme.colorScheme.surface,
                    contentColor = iconTint
                ),
                modifier = modifier
                    .heightIn(min = 48.dp)
                    .semantics {
                        contentDescription = actionDescription
                        stateDescription = currentStateDescription
                    }
            ) {
                FavoriteHeartGraphic(
                    isFavorited = isFavorited,
                    isToggling = isToggling,
                    iconTint = effectiveIconTint,
                    iconSizeDp = 18
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = stringResource(
                        if (isFavorited) R.string.wishlist_action_saved else R.string.wishlist_action_save
                    ),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
private fun FavoriteHeartGraphic(isFavorited: Boolean, isToggling: Boolean, iconTint: Color, iconSizeDp: Int) {
    if (isToggling) {
        CircularProgressIndicator(
            modifier = Modifier.size(18.dp),
            strokeWidth = 2.dp,
            color = MaterialTheme.colorScheme.primary
        )
    } else {
        Icon(
            imageVector = if (isFavorited) Icons.Filled.Favorite else Icons.Outlined.FavoriteBorder,
            contentDescription = null,
            tint = iconTint,
            modifier = Modifier.size(iconSizeDp.dp)
        )
    }
}

@Preview(name = "FavoriteHeartButton - Light", showBackground = true)
@Composable
private fun FavoriteHeartButtonLightPreview() {
    MiniAirbnbTheme(darkTheme = false) {
        FavoriteHeartButtonPreviewContent()
    }
}

@Preview(
    name = "FavoriteHeartButton - Dark",
    showBackground = true,
    uiMode = Configuration.UI_MODE_NIGHT_YES
)
@Composable
private fun FavoriteHeartButtonDarkPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        FavoriteHeartButtonPreviewContent()
    }
}

@Composable
private fun FavoriteHeartButtonPreviewContent() {
    Surface(color = MaterialTheme.colorScheme.background) {
        Column(
            modifier = Modifier.padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                FavoriteHeartButton(
                    isFavorited = false,
                    onToggle = {},
                    style = FavoriteHeartButtonStyle.ICON_ONLY
                )
                FavoriteHeartButton(
                    isFavorited = true,
                    onToggle = {},
                    style = FavoriteHeartButtonStyle.ICON_ONLY
                )
                FavoriteHeartButton(
                    isFavorited = true,
                    isToggling = true,
                    onToggle = {},
                    style = FavoriteHeartButtonStyle.ICON_ONLY
                )
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                FavoriteHeartButton(
                    isFavorited = false,
                    onToggle = {},
                    style = FavoriteHeartButtonStyle.LABELED
                )
                FavoriteHeartButton(
                    isFavorited = true,
                    onToggle = {},
                    style = FavoriteHeartButtonStyle.LABELED
                )
                FavoriteHeartButton(
                    isFavorited = false,
                    isToggling = true,
                    onToggle = {},
                    style = FavoriteHeartButtonStyle.LABELED
                )
            }
        }
    }
}
