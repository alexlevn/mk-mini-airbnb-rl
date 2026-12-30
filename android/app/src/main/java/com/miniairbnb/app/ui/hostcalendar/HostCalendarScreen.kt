package com.miniairbnb.app.ui.hostcalendar

import androidx.annotation.StringRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.miniairbnb.app.R
import com.miniairbnb.app.domain.CALENDAR_WEEKDAY_LABELS
import com.miniairbnb.app.domain.CalendarDay
import com.miniairbnb.app.domain.CalendarDayStatus
import com.miniairbnb.app.domain.MAX_BLOCK_REASON_LENGTH
import com.miniairbnb.app.domain.calendarDayNumber
import com.miniairbnb.app.domain.formatIsoDate
import com.miniairbnb.app.ui.theme.MiniAirbnbTheme

@Composable
fun HostCalendarScreen(
    uiState: HostCalendarUiState,
    onNavigateBack: () -> Unit,
    onRefresh: () -> Unit,
    onPreviousMonth: () -> Unit,
    onNextMonth: () -> Unit,
    onSelectDate: (String) -> Unit,
    onReasonChange: (String) -> Unit,
    onBlockSelectedDates: () -> Unit,
    onUnblockSelectedDates: () -> Unit,
    onClearSelection: () -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier
) {
    val focusManager = LocalFocusManager.current
    val monthHeading = remember(uiState.currentMonth) { uiState.monthHeading }
    val weeks = remember(uiState.currentMonth, uiState.days) { uiState.gridCells.chunked(7) }
    val selectedBlockedReasons = remember(uiState.days, uiState.selectedStartDate, uiState.selectedEndDate) {
        if (!uiState.hasSelection) {
            emptyList()
        } else {
            uiState.days.filter { day ->
                uiState.isDateSelected(day.date) &&
                    day.status == CalendarDayStatus.BLOCKED &&
                    !day.reason.isNullOrBlank()
            }
        }
    }

    Box(
        modifier = modifier.fillMaxSize(),
        contentAlignment = Alignment.TopCenter
    ) {
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .widthIn(max = 600.dp),
            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            item(key = "header", contentType = "header") {
                CalendarHeader(
                    listingTitle = uiState.listingTitle,
                    isLoading = uiState.isLoading,
                    isMutating = uiState.isMutating,
                    onNavigateBack = onNavigateBack,
                    onRefresh = onRefresh
                )
            }

            uiState.infoMessage?.let { info ->
                item(key = "info_banner", contentType = "info_banner") {
                    CalendarInfoBanner(message = info)
                }
            }

            if (uiState.conflictingDates.isNotEmpty()) {
                item(key = "conflict_card", contentType = "conflict_card") {
                    CalendarConflictCard(
                        message = uiState.bannerError,
                        conflictingDates = uiState.conflictingDates
                    )
                }
            } else {
                uiState.bannerError?.let { error ->
                    item(key = "error_banner", contentType = "error_banner") {
                        CalendarErrorBanner(
                            message = error,
                            isNetworkError = uiState.isNetworkError,
                            showRetry = uiState.canRetry,
                            isRetrying = uiState.isLoading || uiState.isMutating,
                            onRetry = onRetry
                        )
                    }
                }
            }

            item(key = "month_grid", contentType = "month_grid") {
                CalendarMonthCard(
                    uiState = uiState,
                    monthHeading = monthHeading,
                    weeks = weeks,
                    onPreviousMonth = onPreviousMonth,
                    onNextMonth = onNextMonth,
                    onSelectDate = onSelectDate
                )
            }

            item(key = "selection_actions", contentType = "selection_actions") {
                CalendarSelectionCard(
                    uiState = uiState,
                    selectedBlockedReasons = selectedBlockedReasons,
                    onReasonChange = onReasonChange,
                    onBlockSelectedDates = {
                        focusManager.clearFocus()
                        onBlockSelectedDates()
                    },
                    onUnblockSelectedDates = {
                        focusManager.clearFocus()
                        onUnblockSelectedDates()
                    },
                    onClearSelection = {
                        focusManager.clearFocus()
                        onClearSelection()
                    },
                    onDoneIme = { focusManager.clearFocus() }
                )
            }
        }
    }
}

@Composable
private fun CalendarHeader(
    listingTitle: String,
    isLoading: Boolean,
    isMutating: Boolean,
    onNavigateBack: () -> Unit,
    onRefresh: () -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier.weight(1f),
                contentAlignment = Alignment.CenterStart
            ) {
                TextButton(
                    onClick = onNavigateBack,
                    enabled = !isMutating,
                    contentPadding = PaddingValues(horizontal = 4.dp, vertical = 8.dp),
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = stringResource(R.string.host_calendar_action_back),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            OutlinedButton(
                onClick = onRefresh,
                enabled = !isLoading && !isMutating,
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                if (isLoading) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp
                    )
                } else {
                    Icon(
                        imageVector = Icons.Outlined.Refresh,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                }
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = stringResource(R.string.host_calendar_action_refresh),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }

        Text(
            text = stringResource(R.string.host_calendar_title),
            style = MaterialTheme.typography.headlineMedium,
            color = MaterialTheme.colorScheme.onBackground
        )

        if (listingTitle.isNotBlank()) {
            Text(
                text = listingTitle,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
        }

        Text(
            text = stringResource(R.string.host_calendar_subtitle),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CalendarMonthCard(
    uiState: HostCalendarUiState,
    monthHeading: String,
    weeks: List<List<CalendarDay?>>,
    onPreviousMonth: () -> Unit,
    onNextMonth: () -> Unit,
    onSelectDate: (String) -> Unit
) {
    CalendarCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedButton(
                onClick = onPreviousMonth,
                enabled = !uiState.isMutating,
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                Text(
                    text = stringResource(R.string.host_calendar_action_previous),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            Text(
                text = monthHeading,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
            )

            OutlinedButton(
                onClick = onNextMonth,
                enabled = !uiState.isMutating,
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                Text(
                    text = stringResource(R.string.host_calendar_action_next),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }

        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            CalendarDayStatus.entries.forEach { status ->
                CalendarLegendItem(status = status)
            }
        }

        if (uiState.isLoading && weeks.isEmpty()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 12.dp)
                    .semantics(mergeDescendants = true) {},
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                CircularProgressIndicator(
                    modifier = Modifier.size(24.dp),
                    strokeWidth = 2.5.dp,
                    color = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = stringResource(R.string.host_calendar_loading),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        } else if (weeks.isEmpty()) {
            Text(
                text = stringResource(R.string.host_calendar_unavailable),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        } else {
            if (uiState.isLoading) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .semantics(mergeDescendants = true) {},
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.primary
                    )
                    Text(
                        text = stringResource(R.string.host_calendar_loading_month),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                CALENDAR_WEEKDAY_LABELS.forEach { label ->
                    Text(
                        text = label,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                        maxLines = 1,
                        overflow = TextOverflow.Clip,
                        modifier = Modifier.weight(1f)
                    )
                }
            }

            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                weeks.forEach { week ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        week.forEach { day ->
                            if (day == null) {
                                Spacer(
                                    modifier = Modifier
                                        .weight(1f)
                                        .heightIn(min = 48.dp)
                                )
                            } else {
                                CalendarDayCell(
                                    day = day,
                                    isSelected = uiState.isDateSelected(day.date),
                                    enabled = !uiState.isMutating,
                                    onClick = { onSelectDate(day.date) },
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CalendarLegendItem(status: CalendarDayStatus) {
    val containerColor = calendarDayContainerColor(status)
    val contentColor = calendarDayContentColor(status)
    val borderColor = calendarDayBorderColor(status)
    val badgeText = stringResource(calendarDayStatusBadgeRes(status))
    val labelText = stringResource(calendarDayStatusLabelRes(status))

    Row(
        modifier = Modifier.semantics(mergeDescendants = true) {},
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Surface(
            shape = MaterialTheme.shapes.small,
            color = containerColor,
            contentColor = contentColor,
            border = BorderStroke(1.dp, borderColor)
        ) {
            Text(
                text = badgeText,
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
            )
        }
        Text(
            text = labelText,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun CalendarDayCell(
    day: CalendarDay,
    isSelected: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val dayNumber = remember(day.date) { calendarDayNumber(day.date)?.toString() ?: day.date }
    val formattedDate = remember(day.date) { formatIsoDate(day.date) ?: day.date }
    val statusLabel = stringResource(calendarDayStatusLabelRes(day.status))
    val statusBadge = stringResource(calendarDayStatusBadgeRes(day.status))
    val trimmedReason = day.reason?.trim()?.takeIf { it.isNotEmpty() }

    val cellDescription = when {
        isSelected && trimmedReason != null -> stringResource(
            R.string.host_calendar_day_desc_selected_with_reason,
            formattedDate,
            statusLabel,
            trimmedReason
        )

        isSelected -> stringResource(
            R.string.host_calendar_day_desc_selected,
            formattedDate,
            statusLabel
        )

        trimmedReason != null -> stringResource(
            R.string.host_calendar_day_desc_with_reason,
            formattedDate,
            statusLabel,
            trimmedReason
        )

        else -> stringResource(
            R.string.host_calendar_day_desc,
            formattedDate,
            statusLabel
        )
    }

    val containerColor = calendarDayContainerColor(day.status)
    val contentColor = calendarDayContentColor(day.status)
    val border = if (isSelected) {
        // Use high-contrast onBackground border so selection stands out across all three status fills.
        BorderStroke(2.5.dp, MaterialTheme.colorScheme.onBackground)
    } else {
        BorderStroke(1.dp, calendarDayBorderColor(day.status))
    }

    Surface(
        onClick = onClick,
        enabled = enabled,
        shape = MaterialTheme.shapes.small,
        color = containerColor,
        contentColor = contentColor,
        border = border,
        modifier = modifier
            .heightIn(min = 48.dp)
            .semantics(mergeDescendants = true) {
                selected = isSelected
                contentDescription = cellDescription
            }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 2.dp, vertical = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Text(
                text = dayNumber,
                style = MaterialTheme.typography.labelLarge,
                maxLines = 1,
                softWrap = false,
                overflow = TextOverflow.Clip
            )
            Text(
                text = statusBadge,
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
                softWrap = false,
                overflow = TextOverflow.Clip
            )
        }
    }
}

@Composable
private fun CalendarSelectionCard(
    uiState: HostCalendarUiState,
    selectedBlockedReasons: List<CalendarDay>,
    onReasonChange: (String) -> Unit,
    onBlockSelectedDates: () -> Unit,
    onUnblockSelectedDates: () -> Unit,
    onClearSelection: () -> Unit,
    onDoneIme: () -> Unit
) {
    val startDate = uiState.selectedStartDate
    val endDate = uiState.selectedEndDate
    val trimmedReasonLength = uiState.reasonInput.trim().length
    val isReasonOverLimit = trimmedReasonLength > MAX_BLOCK_REASON_LENGTH

    CalendarCard {
        Text(
            text = stringResource(R.string.host_calendar_selection_title),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface
        )

        if (startDate == null || endDate == null) {
            Text(
                text = stringResource(R.string.host_calendar_selection_empty),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        } else {
            val formattedStart = formatIsoDate(startDate) ?: startDate
            val formattedEnd = formatIsoDate(endDate) ?: endDate
            val rangeLabel = if (startDate == endDate) {
                formattedStart
            } else {
                stringResource(R.string.host_calendar_selection_range, formattedStart, formattedEnd)
            }
            val dayCountLabel = pluralStringResource(
                id = R.plurals.host_calendar_selected_days_count,
                count = uiState.selectedDayCount,
                uiState.selectedDayCount
            )

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics(mergeDescendants = true) {},
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(
                    text = rangeLabel,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = dayCountLabel,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            if (selectedBlockedReasons.isNotEmpty()) {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = MaterialTheme.shapes.small,
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    contentColor = MaterialTheme.colorScheme.onSurfaceVariant
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(12.dp)
                            .semantics(mergeDescendants = true) {},
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text(
                            text = stringResource(R.string.host_calendar_existing_reason_heading),
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        selectedBlockedReasons.forEach { blockedDay ->
                            val reasonText = blockedDay.reason?.trim().orEmpty()
                            val displayText = if (selectedBlockedReasons.size == 1 && startDate == endDate) {
                                reasonText
                            } else {
                                stringResource(
                                    R.string.host_calendar_existing_reason_item,
                                    formatIsoDate(blockedDay.date) ?: blockedDay.date,
                                    reasonText
                                )
                            }
                            Text(
                                text = displayText,
                                style = MaterialTheme.typography.bodyMedium
                            )
                        }
                    }
                }
            }
        }

        OutlinedTextField(
            value = uiState.reasonInput,
            onValueChange = onReasonChange,
            enabled = !uiState.isMutating,
            isError = isReasonOverLimit,
            label = { Text(text = stringResource(R.string.host_calendar_label_reason)) },
            placeholder = { Text(text = stringResource(R.string.host_calendar_placeholder_reason)) },
            supportingText = {
                Text(
                    text = pluralStringResource(
                        id = R.plurals.host_calendar_reason_helper,
                        count = MAX_BLOCK_REASON_LENGTH,
                        trimmedReasonLength,
                        MAX_BLOCK_REASON_LENGTH
                    )
                )
            },
            minLines = 2,
            maxLines = 4,
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Sentences,
                imeAction = ImeAction.Done
            ),
            keyboardActions = KeyboardActions(onDone = { onDoneIme() }),
            modifier = Modifier.fillMaxWidth()
        )

        if (uiState.isMutating) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics(mergeDescendants = true) {},
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp,
                    color = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = stringResource(R.string.host_calendar_action_updating),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        Button(
            onClick = onBlockSelectedDates,
            enabled = uiState.canMutateSelection,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            Text(
                text = stringResource(R.string.host_calendar_action_block),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }

        OutlinedButton(
            onClick = onUnblockSelectedDates,
            enabled = uiState.canMutateSelection,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            Text(
                text = stringResource(R.string.host_calendar_action_unblock),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }

        TextButton(
            onClick = onClearSelection,
            enabled = uiState.hasSelection && !uiState.isMutating,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
        ) {
            Text(
                text = stringResource(R.string.host_calendar_action_clear_selection),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun CalendarInfoBanner(message: String, modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.secondaryContainer,
        contentColor = MaterialTheme.colorScheme.onSecondaryContainer
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp)
                .semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = stringResource(R.string.auth_banner_info_title),
                style = MaterialTheme.typography.labelLarge
            )
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium
            )
        }
    }
}

@Composable
private fun CalendarErrorBanner(
    message: String,
    isNetworkError: Boolean,
    showRetry: Boolean,
    isRetrying: Boolean,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier
) {
    val titleRes = if (isNetworkError) {
        R.string.auth_banner_network_title
    } else {
        R.string.auth_banner_error_title
    }

    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.errorContainer,
        contentColor = MaterialTheme.colorScheme.onErrorContainer
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Column(
                modifier = Modifier.semantics(mergeDescendants = true) {},
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(
                    text = stringResource(titleRes),
                    style = MaterialTheme.typography.labelLarge
                )
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodyMedium
                )
            }

            if (showRetry) {
                val borderColor = if (isRetrying) {
                    MaterialTheme.colorScheme.outline
                } else {
                    MaterialTheme.colorScheme.onErrorContainer
                }
                OutlinedButton(
                    onClick = onRetry,
                    enabled = !isRetrying,
                    border = BorderStroke(1.dp, borderColor),
                    colors = ButtonDefaults.outlinedButtonColors(
                        contentColor = MaterialTheme.colorScheme.onErrorContainer
                    ),
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text(
                        text = stringResource(
                            if (isRetrying) R.string.auth_action_retrying else R.string.auth_action_retry
                        )
                    )
                }
            }
        }
    }
}

@Composable
private fun CalendarConflictCard(message: String?, conflictingDates: List<String>, modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.errorContainer,
        contentColor = MaterialTheme.colorScheme.onErrorContainer,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.error)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp)
                .semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Text(
                text = stringResource(R.string.host_calendar_conflict_title),
                style = MaterialTheme.typography.labelLarge
            )
            if (!message.isNullOrBlank()) {
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodyMedium
                )
            }
            Text(
                text = stringResource(R.string.host_calendar_conflict_description),
                style = MaterialTheme.typography.bodyMedium
            )
            conflictingDates.forEach { isoDate ->
                Text(
                    text = stringResource(
                        R.string.host_calendar_conflict_date_item,
                        formatIsoDate(isoDate) ?: isoDate
                    ),
                    style = MaterialTheme.typography.bodyMedium
                )
            }
        }
    }
}

@Composable
private fun CalendarCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            content = content
        )
    }
}

@Composable
private fun calendarDayContainerColor(status: CalendarDayStatus) = when (status) {
    CalendarDayStatus.AVAILABLE -> MaterialTheme.colorScheme.surface
    CalendarDayStatus.BLOCKED -> MaterialTheme.colorScheme.primaryContainer
    CalendarDayStatus.CONFIRMED -> MaterialTheme.colorScheme.secondaryContainer
}

@Composable
private fun calendarDayContentColor(status: CalendarDayStatus) = when (status) {
    CalendarDayStatus.AVAILABLE -> MaterialTheme.colorScheme.onSurface
    CalendarDayStatus.BLOCKED -> MaterialTheme.colorScheme.onPrimaryContainer
    CalendarDayStatus.CONFIRMED -> MaterialTheme.colorScheme.onSecondaryContainer
}

@Composable
private fun calendarDayBorderColor(status: CalendarDayStatus) = when (status) {
    CalendarDayStatus.AVAILABLE -> MaterialTheme.colorScheme.outline
    CalendarDayStatus.BLOCKED -> MaterialTheme.colorScheme.primary
    CalendarDayStatus.CONFIRMED -> MaterialTheme.colorScheme.secondary
}

@StringRes
private fun calendarDayStatusLabelRes(status: CalendarDayStatus): Int = when (status) {
    CalendarDayStatus.AVAILABLE -> R.string.host_calendar_status_available
    CalendarDayStatus.BLOCKED -> R.string.host_calendar_status_blocked
    CalendarDayStatus.CONFIRMED -> R.string.host_calendar_status_confirmed
}

@StringRes
private fun calendarDayStatusBadgeRes(status: CalendarDayStatus): Int = when (status) {
    CalendarDayStatus.AVAILABLE -> R.string.host_calendar_cell_badge_available
    CalendarDayStatus.BLOCKED -> R.string.host_calendar_cell_badge_blocked
    CalendarDayStatus.CONFIRMED -> R.string.host_calendar_cell_badge_confirmed
}

private fun sampleMay2027Days(): List<CalendarDay> = (1..31).map { dayOfMonth ->
    val isoDate = "2027-05-${dayOfMonth.toString().padStart(2, '0')}"
    when (dayOfMonth) {
        10, 11 -> CalendarDay(
            date = isoDate,
            status = CalendarDayStatus.BLOCKED,
            reason = "Annual maintenance"
        )

        18, 19 -> CalendarDay(
            date = isoDate,
            status = CalendarDayStatus.CONFIRMED,
            reason = null
        )

        else -> CalendarDay(
            date = isoDate,
            status = CalendarDayStatus.AVAILABLE,
            reason = null
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun HostCalendarScreenLightPreview() {
    MiniAirbnbTheme {
        Surface(color = MaterialTheme.colorScheme.background) {
            HostCalendarScreen(
                uiState = HostCalendarUiState(
                    listingId = "lst-1",
                    listingTitle = "Sunlit Loft Near South Congress",
                    currentMonth = "2027-05",
                    days = sampleMay2027Days(),
                    selectedStartDate = "2027-05-10",
                    selectedEndDate = "2027-05-11",
                    hasLoaded = true,
                    infoMessage = "Blocked 2 dates."
                ),
                onNavigateBack = {},
                onRefresh = {},
                onPreviousMonth = {},
                onNextMonth = {},
                onSelectDate = {},
                onReasonChange = {},
                onBlockSelectedDates = {},
                onUnblockSelectedDates = {},
                onClearSelection = {},
                onRetry = {}
            )
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun HostCalendarScreenDarkConflictPreview() {
    MiniAirbnbTheme(darkTheme = true) {
        Surface(color = MaterialTheme.colorScheme.background) {
            HostCalendarScreen(
                uiState = HostCalendarUiState(
                    listingId = "lst-1",
                    listingTitle = "Sunlit Loft Near South Congress",
                    currentMonth = "2027-05",
                    days = sampleMay2027Days(),
                    selectedStartDate = "2027-05-17",
                    selectedEndDate = "2027-05-20",
                    reasonInput = "Owner stay",
                    hasLoaded = true,
                    bannerError = "Cannot block dates that already have a confirmed booking.",
                    conflictingDates = listOf("2027-05-18", "2027-05-19")
                ),
                onNavigateBack = {},
                onRefresh = {},
                onPreviousMonth = {},
                onNextMonth = {},
                onSelectDate = {},
                onReasonChange = {},
                onBlockSelectedDates = {},
                onUnblockSelectedDates = {},
                onClearSelection = {},
                onRetry = {}
            )
        }
    }
}
