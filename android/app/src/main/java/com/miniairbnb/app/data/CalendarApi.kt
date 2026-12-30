package com.miniairbnb.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

interface CalendarApi {
    @GET("api/v1/host/listings/{listingId}/calendar")
    suspend fun getHostListingCalendar(
        @Header("Authorization") authorization: String,
        @Path("listingId") listingId: String,
        @Query("month") month: String? = null
    ): Response<HostCalendarMonthResponseDto>

    @POST("api/v1/host/listings/{listingId}/calendar/blocked-dates")
    suspend fun blockHostListingDates(
        @Header("Authorization") authorization: String,
        @Path("listingId") listingId: String,
        @Body body: BlockDatesRequestDto
    ): Response<BlockDatesResponseDto>

    @DELETE("api/v1/host/listings/{listingId}/calendar/blocked-dates")
    suspend fun unblockHostListingDates(
        @Header("Authorization") authorization: String,
        @Path("listingId") listingId: String,
        @Query("start_date") startDate: String,
        @Query("end_date") endDate: String
    ): Response<UnblockDatesResponseDto>
}

@Serializable
data class CalendarDayDto(
    @SerialName("date")
    val date: String,
    @SerialName("status")
    val status: String,
    @SerialName("reason")
    val reason: String? = null
)

@Serializable
data class BlockedDateRecordDto(
    @SerialName("id")
    val id: String,
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("blocked_date")
    val blockedDate: String,
    @SerialName("reason")
    val reason: String? = null,
    @SerialName("created_at")
    val createdAt: String
)

@Serializable
data class HostCalendarMonthResponseDto(
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("month")
    val month: String,
    @SerialName("days")
    val days: List<CalendarDayDto>
)

// Omit default value on reason so kotlinx.serialization encodes explicit null when clearing a reason.
@Serializable
data class BlockDatesRequestDto(
    @SerialName("start_date")
    val startDate: String,
    @SerialName("end_date")
    val endDate: String,
    @SerialName("reason")
    val reason: String?
)

@Serializable
data class BlockDatesResponseDto(
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("blocked_dates")
    val blockedDates: List<BlockedDateRecordDto>
)

@Serializable
data class UnblockDatesResponseDto(
    @SerialName("listing_id")
    val listingId: String,
    @SerialName("unblocked_dates")
    val unblockedDates: List<String>
)
