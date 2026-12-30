import Foundation
import MiniAirbnbCore
import Testing

private let sampleBookingID = "44444444-4444-4444-8444-444444444444"
private let sampleBookingListingID = "22222222-2222-4222-8222-222222222222"
private let sampleBookingGuestID = "11111111-1111-4111-8111-111111111111"
private let sampleBookingHostID = "33333333-3333-4333-8333-333333333333"

private func makeBookingBaseURL() throws -> URL {
    try #require(URL(string: "http://127.0.0.1:23313"))
}

private func makeBookingHTTPResponse(url: URL, statusCode: Int) throws -> HTTPURLResponse {
    try #require(
        HTTPURLResponse(
            url: url,
            statusCode: statusCode,
            httpVersion: nil,
            headerFields: ["Content-Type": "application/json"]
        )
    )
}

private func makeSampleBookingListingSummary(
    id: String = sampleBookingListingID,
    title: String = "Sunny Mission Loft"
) -> BookingListingSummary {
    BookingListingSummary(
        id: id,
        title: title,
        propertyType: .apartment,
        city: "San Francisco",
        neighborhood: "Mission District",
        coverPhotoURL: "/uploads/listings/cover.jpg"
    )
}

private func makeSampleBookingHost() -> PublicListingHost {
    PublicListingHost(
        id: sampleBookingHostID,
        fullName: "Jordan Host",
        avatarURL: "/uploads/avatars/jordan.jpg"
    )
}

private func makeSampleGuestBookingSummary(
    id: String = sampleBookingID,
    status: BookingStatus = .pending,
    checkIn: String = "2027-06-10",
    checkOut: String = "2027-06-13",
    nights: Int = 3,
    nightlyPriceSnapshotCents: Int = 12_000,
    cleaningFeeSnapshotCents: Int = 2_500
) -> GuestBookingSummary {
    GuestBookingSummary(
        id: id,
        listingID: sampleBookingListingID,
        guestID: sampleBookingGuestID,
        checkIn: checkIn,
        checkOut: checkOut,
        nights: nights,
        guestsCount: 2,
        nightlyPriceSnapshotCents: nightlyPriceSnapshotCents,
        cleaningFeeSnapshotCents: cleaningFeeSnapshotCents,
        totalPriceCents: nights * nightlyPriceSnapshotCents + cleaningFeeSnapshotCents,
        cancellationPolicySnapshot: .moderate,
        status: status,
        expiresAt: "2027-06-09T14:30:00.000Z",
        createdAt: "2027-06-08T14:30:00.000Z",
        listing: makeSampleBookingListingSummary(),
        host: makeSampleBookingHost()
    )
}

private func makeSampleGuestBookingDetail(
    id: String = sampleBookingID,
    status: BookingStatus = .pending,
    guestNote: String? = "Arriving around 4 PM.",
    checkIn: String = "2027-06-10",
    checkOut: String = "2027-06-13",
    nights: Int = 3,
    nightlyPriceSnapshotCents: Int = 12_000,
    cleaningFeeSnapshotCents: Int = 2_500
) -> GuestBookingDetail {
    GuestBookingDetail(
        id: id,
        listingID: sampleBookingListingID,
        guestID: sampleBookingGuestID,
        checkIn: checkIn,
        checkOut: checkOut,
        nights: nights,
        guestsCount: 2,
        nightlyPriceSnapshotCents: nightlyPriceSnapshotCents,
        cleaningFeeSnapshotCents: cleaningFeeSnapshotCents,
        totalPriceCents: nights * nightlyPriceSnapshotCents + cleaningFeeSnapshotCents,
        cancellationPolicySnapshot: .moderate,
        status: status,
        expiresAt: "2027-06-09T14:30:00.000Z",
        createdAt: "2027-06-08T14:30:00.000Z",
        listing: makeSampleBookingListingSummary(),
        host: makeSampleBookingHost(),
        guestNote: guestNote,
        hostDeclineReason: nil,
        cancelReason: nil,
        cancelPenaltyType: nil,
        cancelPenaltyCents: nil,
        confirmedAt: nil,
        cancelledAt: nil,
        updatedAt: "2027-06-08T14:30:00.000Z"
    )
}

private struct StaticTokenStore: TokenStore, Sendable {
    private let token: String?

    init(token: String?) {
        self.token = token
    }

    func readToken() -> String? { token }
    func writeToken(_ token: String) throws {}
    func clearToken() throws {}
}

private actor FakeBookingRepository: BookingRepository {
    nonisolated let apiBaseURL: URL

    var createHandler: (@Sendable (CreateBookingPayload) async throws -> GuestBookingDetail)?
    var detailHandler: (@Sendable (String) async throws -> GuestBookingDetail)?
    var createResponses: [Result<GuestBookingDetail, Error>] = []
    var tripsResponses: [Result<[GuestBookingSummary], Error>] = []
    var detailResponses: [Result<GuestBookingDetail, Error>] = []
    var cancelPreviewResponses: [Result<CancelBookingPreview, Error>] = []
    var cancelResponses: [Result<GuestBookingDetail, Error>] = []

    private(set) var createCalls: [CreateBookingPayload] = []
    private(set) var tripsCallCount = 0
    private(set) var detailCalls: [String] = []
    private(set) var cancelPreviewCalls: [String] = []
    private(set) var cancelCalls: [(id: String, reason: String?)] = []

    init(baseURL: URL) {
        self.apiBaseURL = baseURL
    }

    nonisolated func resolveMediaURL(path: String?) -> URL? {
        guard let path else {
            return nil
        }
        return APIClient(baseURL: apiBaseURL).resolveMediaURL(path: path)
    }

    func createBookingRequest(
        _ payload: CreateBookingPayload
    ) async throws -> GuestBookingDetail {
        createCalls.append(payload)
        if let createHandler {
            return try await createHandler(payload)
        }
        guard !createResponses.isEmpty else {
            throw BookingError.invalidResponse
        }
        return try createResponses.removeFirst().get()
    }

    func fetchGuestTrips() async throws -> [GuestBookingSummary] {
        tripsCallCount += 1
        guard !tripsResponses.isEmpty else {
            throw BookingError.invalidResponse
        }
        return try tripsResponses.removeFirst().get()
    }

    func fetchGuestBookingDetail(id: String) async throws -> GuestBookingDetail {
        detailCalls.append(id)
        if let detailHandler {
            return try await detailHandler(id)
        }
        guard !detailResponses.isEmpty else {
            throw BookingError.invalidResponse
        }
        return try detailResponses.removeFirst().get()
    }

    func fetchGuestBookingCancelPreview(id: String) async throws -> CancelBookingPreview {
        cancelPreviewCalls.append(id)
        guard !cancelPreviewResponses.isEmpty else {
            throw BookingError.invalidResponse
        }
        return try cancelPreviewResponses.removeFirst().get()
    }

    func cancelGuestBooking(id: String, reason: String?) async throws -> GuestBookingDetail {
        cancelCalls.append((id: id, reason: reason))
        guard !cancelResponses.isEmpty else {
            throw BookingError.invalidResponse
        }
        return try cancelResponses.removeFirst().get()
    }

    func enqueueCreate(_ result: Result<GuestBookingDetail, Error>) {
        createResponses.append(result)
    }

    func enqueueTrips(_ result: Result<[GuestBookingSummary], Error>) {
        tripsResponses.append(result)
    }

    func enqueueDetail(_ result: Result<GuestBookingDetail, Error>) {
        detailResponses.append(result)
    }

    func enqueueCancelPreview(_ result: Result<CancelBookingPreview, Error>) {
        cancelPreviewResponses.append(result)
    }

    func enqueueCancel(_ result: Result<GuestBookingDetail, Error>) {
        cancelResponses.append(result)
    }

    func setCreateHandler(
        _ handler: (@Sendable (CreateBookingPayload) async throws -> GuestBookingDetail)?
    ) {
        createHandler = handler
    }

    func setDetailHandler(
        _ handler: (@Sendable (String) async throws -> GuestBookingDetail)?
    ) {
        detailHandler = handler
    }
}

private actor CapturedBookingRequestBox {
    private(set) var request: URLRequest?

    func store(_ request: URLRequest) {
        self.request = request
    }
}

@Suite("Booking models and UTC timestamp formatting")
struct BookingModelsTests {
    @Test("Booking DTOs decode OpenAPI payloads and never retain private address or contact fields")
    func bookingDtosMatchOpenAPIAndOmitPrivateFields() throws {
        let json = """
            {
              "booking": {
                "id": "44444444-4444-4444-8444-444444444444",
                "listing_id": "22222222-2222-4222-8222-222222222222",
                "guest_id": "11111111-1111-4111-8111-111111111111",
                "check_in": "2027-06-10",
                "check_out": "2027-06-13",
                "nights": 3,
                "guests_count": 2,
                "nightly_price_snapshot_cents": 12000,
                "cleaning_fee_snapshot_cents": 2500,
                "total_price_cents": 38500,
                "cancellation_policy_snapshot": "moderate",
                "status": "pending",
                "expires_at": "2027-06-09T14:30:00.000Z",
                "created_at": "2027-06-08T14:30:00.000Z",
                "listing": {
                  "id": "22222222-2222-4222-8222-222222222222",
                  "title": "Sunny Mission Loft",
                  "property_type": "apartment",
                  "city": "San Francisco",
                  "neighborhood": "Mission District",
                  "cover_photo_url": "/uploads/listings/cover.jpg",
                  "full_address": "123 Secret St",
                  "check_in_instructions": "Door code 9999"
                },
                "host": {
                  "id": "33333333-3333-4333-8333-333333333333",
                  "full_name": "Jordan Host",
                  "avatar_url": "/uploads/avatars/jordan.jpg",
                  "email": "host@example.com",
                  "phone": "+1-555-0100"
                },
                "guest_note": "Arriving at 4 PM",
                "host_decline_reason": null,
                "cancel_reason": null,
                "cancel_penalty_type": null,
                "cancel_penalty_cents": null,
                "confirmed_at": null,
                "cancelled_at": null,
                "updated_at": "2027-06-08T14:30:00.000Z"
              }
            }
            """

        let decoded = try JSONDecoder().decode(
            BookingRequestResponse.self,
            from: Data(json.utf8)
        )
        let booking = decoded.booking

        #expect(booking.id == sampleBookingID)
        #expect(booking.nights == 3)
        #expect(booking.subtotalCents == 36_000)
        #expect(booking.totalPriceCents == 38_500)
        #expect(booking.cancellationPolicySnapshot == .moderate)
        #expect(booking.status == .pending)
        #expect(booking.status.displayLabel == "Pending approval")
        #expect(booking.guestNote == "Arriving at 4 PM")
        #expect(booking.listing.title == "Sunny Mission Loft")
        #expect(booking.listing.coverPhotoURL == "/uploads/listings/cover.jpg")
        #expect(booking.host.fullName == "Jordan Host")

        let reEncoded = try JSONEncoder().encode(booking)
        let reEncodedText = try #require(String(data: reEncoded, encoding: .utf8))
        #expect(!reEncodedText.contains("full_address"))
        #expect(!reEncodedText.contains("check_in_instructions"))
        #expect(!reEncodedText.contains("123 Secret St"))
        #expect(!reEncodedText.contains("Door code 9999"))
        #expect(!reEncodedText.contains("host@example.com"))
        #expect(!reEncodedText.contains("+1-555-0100"))
    }

    @Test("BookingStatus and CancelPenaltyType cover every OpenAPI raw value with English labels")
    func bookingEnumsMatchOpenAPI() {
        #expect(
            BookingStatus.allCases.map(\.rawValue) == [
                "pending",
                "confirmed",
                "declined",
                "cancelled_by_guest",
                "cancelled_by_host",
                "expired",
                "completed",
            ]
        )
        #expect(BookingStatus.pending.displayLabel == "Pending approval")
        #expect(BookingStatus.confirmed.displayLabel == "Confirmed")
        #expect(BookingStatus.declined.displayLabel == "Declined")
        #expect(BookingStatus.cancelledByGuest.displayLabel == "Cancelled by guest")
        #expect(BookingStatus.cancelledByHost.displayLabel == "Cancelled by host")
        #expect(BookingStatus.expired.displayLabel == "Expired")
        #expect(BookingStatus.completed.displayLabel == "Completed")

        #expect(CancelPenaltyType.allCases.map(\.rawValue) == ["free_cancel", "late_cancel"])
        #expect(CancelPenaltyType.freeCancel.displayLabel == "Free cancellation")
        #expect(CancelPenaltyType.lateCancel.displayLabel == "Late cancellation")
    }

    @Test(
        "BookingDateFormatter formats ISO 8601 UTC timestamps with and without fractional seconds")
    func formatUtcTimestampHandlesValidAndInvalidInputs() {
        #expect(
            BookingDateFormatter.formatUtcTimestamp("2027-06-09T14:30:00.000Z")
                == "Jun 9, 2027, 14:30 UTC"
        )
        #expect(
            BookingDateFormatter.formatUtcTimestamp("2027-06-09T05:04:00Z")
                == "Jun 9, 2027, 05:04 UTC"
        )
        #expect(
            BookingDateFormatter.formatUtcTimestamp("2027-06-09T16:30:00+02:00")
                == "Jun 9, 2027, 14:30 UTC"
        )
        #expect(BookingDateFormatter.formatUtcTimestamp("") == nil)
        #expect(BookingDateFormatter.formatUtcTimestamp("2027-06-09") == nil)
        #expect(BookingDateFormatter.formatUtcTimestamp("not-a-timestamp") == nil)
    }

    @Test("GuestBookingDetail and PublicListingDetail decode unlocked address only when present")
    func unlockedAddressDecodingAndStatusGate() throws {
        let confirmedBookingJSON = """
            {
              "booking": {
                "id": "44444444-4444-4444-8444-444444444444",
                "listing_id": "22222222-2222-4222-8222-222222222222",
                "guest_id": "11111111-1111-4111-8111-111111111111",
                "check_in": "2027-06-10",
                "check_out": "2027-06-13",
                "nights": 3,
                "guests_count": 2,
                "nightly_price_snapshot_cents": 12000,
                "cleaning_fee_snapshot_cents": 2500,
                "total_price_cents": 38500,
                "cancellation_policy_snapshot": "moderate",
                "status": "confirmed",
                "expires_at": "2027-06-09T14:30:00.000Z",
                "created_at": "2027-06-08T14:30:00.000Z",
                "listing": {
                  "id": "22222222-2222-4222-8222-222222222222",
                  "title": "Sunny Mission Loft",
                  "property_type": "apartment",
                  "city": "San Francisco",
                  "neighborhood": "Mission District",
                  "cover_photo_url": "/uploads/listings/cover.jpg"
                },
                "host": {
                  "id": "33333333-3333-4333-8333-333333333333",
                  "full_name": "Jordan Host",
                  "avatar_url": "/uploads/avatars/jordan.jpg"
                },
                "guest_note": null,
                "host_decline_reason": null,
                "cancel_reason": null,
                "cancel_penalty_type": null,
                "cancel_penalty_cents": null,
                "confirmed_at": "2027-06-08T16:00:00.000Z",
                "cancelled_at": null,
                "updated_at": "2027-06-08T16:00:00.000Z",
                "full_address": "742 Valencia St, Apt 4B",
                "check_in_instructions": "Keypad code 4821 at side gate."
              }
            }
            """

        let confirmed = try JSONDecoder().decode(
            BookingRequestResponse.self,
            from: Data(confirmedBookingJSON.utf8)
        ).booking
        #expect(confirmed.fullAddress == "742 Valencia St, Apt 4B")
        #expect(confirmed.checkInInstructions == "Keypad code 4821 at side gate.")
        #expect(confirmed.hasUnlockedAddress == true)

        let pendingWithAddress = GuestBookingDetail(
            id: sampleBookingID,
            listingID: sampleBookingListingID,
            guestID: sampleBookingGuestID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            nights: 3,
            guestsCount: 2,
            nightlyPriceSnapshotCents: 12_000,
            cleaningFeeSnapshotCents: 2_500,
            totalPriceCents: 38_500,
            cancellationPolicySnapshot: .moderate,
            status: .pending,
            expiresAt: "2027-06-09T14:30:00.000Z",
            createdAt: "2027-06-08T14:30:00.000Z",
            listing: makeSampleBookingListingSummary(),
            host: makeSampleBookingHost(),
            updatedAt: "2027-06-08T14:30:00.000Z",
            fullAddress: "742 Valencia St, Apt 4B",
            checkInInstructions: "Keypad code 4821"
        )
        #expect(pendingWithAddress.hasUnlockedAddress == false)

        let pendingWithoutAddress = makeSampleGuestBookingDetail(status: .pending)
        #expect(pendingWithoutAddress.fullAddress == nil)
        #expect(pendingWithoutAddress.checkInInstructions == nil)
        #expect(pendingWithoutAddress.hasUnlockedAddress == false)

        let completedWithAddress = GuestBookingDetail(
            id: sampleBookingID,
            listingID: sampleBookingListingID,
            guestID: sampleBookingGuestID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            nights: 3,
            guestsCount: 2,
            nightlyPriceSnapshotCents: 12_000,
            cleaningFeeSnapshotCents: 2_500,
            totalPriceCents: 38_500,
            cancellationPolicySnapshot: .moderate,
            status: .completed,
            expiresAt: "2027-06-09T14:30:00.000Z",
            createdAt: "2027-06-08T14:30:00.000Z",
            listing: makeSampleBookingListingSummary(),
            host: makeSampleBookingHost(),
            updatedAt: "2027-06-14T10:00:00.000Z",
            fullAddress: "742 Valencia St, Apt 4B",
            checkInInstructions: nil
        )
        #expect(completedWithAddress.hasUnlockedAddress == true)

        let unlockedListingJSON = """
            {
              "listing": {
                "id": "22222222-2222-4222-8222-222222222222",
                "host_id": "33333333-3333-4333-8333-333333333333",
                "title": "Sunny Mission Loft",
                "description": "Bright top-floor apartment.",
                "property_type": "apartment",
                "city": "San Francisco",
                "neighborhood": "Mission District",
                "house_rules": "No smoking.",
                "max_guests": 4,
                "bedrooms": 2,
                "beds": 2,
                "bathrooms": 1.5,
                "amenities": ["wifi", "kitchen"],
                "nightly_price_cents": 12000,
                "cleaning_fee_cents": 2500,
                "min_nights": 2,
                "cancellation_policy": "moderate",
                "status": "published",
                "avg_rating": null,
                "review_count": 0,
                "photos": [],
                "created_at": "2027-05-01T10:00:00.000Z",
                "updated_at": "2027-05-02T10:00:00.000Z",
                "host": {
                  "id": "33333333-3333-4333-8333-333333333333",
                  "full_name": "Jordan Host",
                  "avatar_url": null
                },
                "full_address": "742 Valencia St, Apt 4B",
                "check_in_instructions": "Ring buzzer 4B."
              },
              "calendar": {
                "month": "2027-06",
                "unavailable_dates": ["2027-06-10"]
              }
            }
            """

        let unlockedDetail = try JSONDecoder().decode(
            PublicListingDetailResponse.self,
            from: Data(unlockedListingJSON.utf8)
        ).listing
        #expect(unlockedDetail.fullAddress == "742 Valencia St, Apt 4B")
        #expect(unlockedDetail.checkInInstructions == "Ring buzzer 4B.")
        #expect(unlockedDetail.hasUnlockedAddress == true)

        let unlockedFieldsFragment =
            ",\n    \"full_address\": \"742 Valencia St, Apt 4B\","
            + "\n    \"check_in_instructions\": \"Ring buzzer 4B.\""
        let publicListingJSON = unlockedListingJSON.replacingOccurrences(
            of: unlockedFieldsFragment,
            with: ""
        )
        let publicDetail = try JSONDecoder().decode(
            PublicListingDetailResponse.self,
            from: Data(publicListingJSON.utf8)
        ).listing
        #expect(publicDetail.fullAddress == nil)
        #expect(publicDetail.checkInInstructions == nil)
        #expect(publicDetail.hasUnlockedAddress == false)
    }

    @Test("BookingError.conflict distinguishes conflict codes and fallback messages")
    func bookingErrorConflictCodes() {
        let conflict = BookingError.conflict(message: "", code: "BOOKING_CONFLICT")
        #expect(conflict.errorCode == "BOOKING_CONFLICT")
        #expect(conflict.statusCode == 409)
        #expect(conflict.userMessage.contains("conflict"))

        let expired = BookingError.conflict(message: "", code: "BOOKING_EXPIRED")
        #expect(expired.errorCode == "BOOKING_EXPIRED")
        #expect(expired.userMessage.contains("expired"))

        let invalidState = BookingError.conflict(message: "", code: "BOOKING_INVALID_STATE")
        #expect(invalidState.errorCode == "BOOKING_INVALID_STATE")
        #expect(invalidState.userMessage == "This booking can no longer be updated.")

        let defaultUnavailable = BookingError.conflict(
            message: "Dates blocked.",
            unavailableDates: ["2027-06-10"]
        )
        #expect(defaultUnavailable.errorCode == "BOOKING_DATES_UNAVAILABLE")
        #expect(defaultUnavailable.unavailableDates == ["2027-06-10"])
        #expect(defaultUnavailable.userMessage == "Dates blocked.")
    }

    @Test("CancellationPolicy.policyDescription matches UTC rules for all three tiers")
    func cancellationPolicyDescriptionsMatchD6() {
        #expect(
            CancellationPolicy.flexible.policyDescription
                == "Free cancellation up to 24 hours before check-in (UTC); late cancellation is 100% of the first night."
        )
        #expect(
            CancellationPolicy.moderate.policyDescription
                == "Free cancellation up to 5 days before check-in (UTC); late cancellation is 50% of the total stay."
        )
        #expect(
            CancellationPolicy.strict.policyDescription
                == "Free cancellation within 48 hours of booking and at least 14 days before check-in (UTC); otherwise 100% of the total stay."
        )
    }

    @Test("BookingStatusGroup matches OpenAPI raw values and partitions all BookingStatus values")
    func bookingStatusGroupMatchesAllStatuses() {
        #expect(
            BookingStatusGroup.allCases.map(\.rawValue) == [
                "pending",
                "upcoming",
                "completed",
                "cancelled",
            ]
        )
        #expect(BookingStatusGroup.pending.displayLabel == "Pending")
        #expect(BookingStatusGroup.upcoming.displayLabel == "Upcoming")
        #expect(BookingStatusGroup.completed.displayLabel == "Completed")
        #expect(BookingStatusGroup.cancelled.displayLabel == "Cancelled")

        #expect(BookingStatusGroup.pending.matches(.pending) == true)
        #expect(BookingStatusGroup.upcoming.matches(.confirmed) == true)
        #expect(BookingStatusGroup.completed.matches(.completed) == true)
        #expect(BookingStatusGroup.cancelled.matches(.cancelledByGuest) == true)
        #expect(BookingStatusGroup.cancelled.matches(.cancelledByHost) == true)
        #expect(BookingStatusGroup.cancelled.matches(.declined) == true)
        #expect(BookingStatusGroup.cancelled.matches(.expired) == true)

        // Every BookingStatus belongs to exactly one BookingStatusGroup.
        for status in BookingStatus.allCases {
            let matchingGroups = BookingStatusGroup.allCases.filter { $0.matches(status) }
            #expect(matchingGroups.count == 1)
        }
    }

    @Test("CancelBookingPreview and cancel payloads match OpenAPI schemas")
    func cancelBookingPreviewAndPayloadsMatchOpenAPI() throws {
        let confirmedPreviewJSON = """
            {
              "preview": {
                "booking_id": "44444444-4444-4444-8444-444444444444",
                "status": "confirmed",
                "cancellation_policy": "moderate",
                "cancel_penalty_type": "late_cancel",
                "cancel_penalty_cents": 19250,
                "total_price_cents": 38500,
                "nightly_price_snapshot_cents": 12000,
                "free_cancel_deadline": "2027-06-05T00:00:00.000Z",
                "evaluated_at": "2027-06-07T12:00:00.000Z"
              }
            }
            """
        let confirmedPreview = try JSONDecoder().decode(
            CancelBookingPreviewResponse.self,
            from: Data(confirmedPreviewJSON.utf8)
        ).preview
        #expect(confirmedPreview.bookingID == sampleBookingID)
        #expect(confirmedPreview.status == .confirmed)
        #expect(confirmedPreview.cancellationPolicy == .moderate)
        #expect(confirmedPreview.cancelPenaltyType == .lateCancel)
        #expect(confirmedPreview.cancelPenaltyCents == 19_250)
        #expect(confirmedPreview.totalPriceCents == 38_500)
        #expect(confirmedPreview.nightlyPriceSnapshotCents == 12_000)
        #expect(confirmedPreview.freeCancelDeadline == "2027-06-05T00:00:00.000Z")
        #expect(confirmedPreview.evaluatedAt == "2027-06-07T12:00:00.000Z")

        let pendingPreviewJSON = """
            {
              "preview": {
                "booking_id": "44444444-4444-4444-8444-444444444444",
                "status": "pending",
                "cancellation_policy": "strict",
                "cancel_penalty_type": "free_cancel",
                "cancel_penalty_cents": 0,
                "total_price_cents": 38500,
                "nightly_price_snapshot_cents": 12000,
                "free_cancel_deadline": null,
                "evaluated_at": "2027-06-08T15:00:00.000Z"
              }
            }
            """
        let pendingPreview = try JSONDecoder().decode(
            CancelBookingPreviewResponse.self,
            from: Data(pendingPreviewJSON.utf8)
        ).preview
        #expect(pendingPreview.status == .pending)
        #expect(pendingPreview.cancelPenaltyType == .freeCancel)
        #expect(pendingPreview.cancelPenaltyCents == 0)
        #expect(pendingPreview.freeCancelDeadline == nil)

        #expect(GuestCancelBookingPayload.maxCancelReasonLength == 500)
        #expect(HostCancelBookingPayload.maxCancelReasonLength == 500)

        let guestPayloadData = try JSONEncoder().encode(
            GuestCancelBookingPayload(cancelReason: "Change of travel plans")
        )
        let guestPayloadText = try #require(String(data: guestPayloadData, encoding: .utf8))
        #expect(guestPayloadText.contains("\"cancel_reason\":\"Change of travel plans\""))

        let hostPayloadData = try JSONEncoder().encode(
            HostCancelBookingPayload(cancelReason: "Emergency plumbing maintenance")
        )
        let hostPayloadText = try #require(String(data: hostPayloadData, encoding: .utf8))
        #expect(hostPayloadText.contains("\"cancel_reason\":\"Emergency plumbing maintenance\""))
    }
}

@Suite("Booking APIClient and RemoteBookingRepository")
struct BookingAPIClientTests {
    @Test("createBookingRequest sends Bearer POST without cookies and decodes 201 booking")
    func createBookingRequestSendsExpectedRequest() async throws {
        let baseURL = try makeBookingBaseURL()
        let captured = CapturedBookingRequestBox()
        let expectedDetail = makeSampleGuestBookingDetail()
        let responseBody = try JSONEncoder().encode(
            BookingRequestResponse(booking: expectedDetail)
        )

        let client = APIClient(baseURL: baseURL) { request in
            await captured.store(request)
            let url = try #require(request.url)
            let response = try makeBookingHTTPResponse(url: url, statusCode: 201)
            return (responseBody, response)
        }
        let repo = RemoteBookingRepository(
            apiClient: client,
            tokenStore: StaticTokenStore(token: "guest-session-token")
        )

        let payload = CreateBookingPayload(
            listingID: sampleBookingListingID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            guestsCount: 2,
            guestNote: "Arriving around 4 PM."
        )
        let booking = try await repo.createBookingRequest(payload)

        #expect(booking == expectedDetail)
        let request = try #require(await captured.request)
        #expect(request.httpMethod == "POST")
        #expect(request.url?.path == "/api/v1/bookings")
        #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer guest-session-token")
        #expect(request.httpShouldHandleCookies == false)
        #expect(request.cachePolicy == .reloadIgnoringLocalCacheData)

        let sentBody = try #require(request.httpBody)
        let decodedPayload = try JSONDecoder().decode(CreateBookingPayload.self, from: sentBody)
        #expect(decodedPayload == payload)
    }

    @Test("APIClient maps 409 conflict with unavailable_dates, 403, 404, 401, and offline errors")
    func bookingApiMapsErrorsAccurately() async throws {
        let baseURL = try makeBookingBaseURL()
        let conflictJSON = """
            {
              "error": {
                "code": "BOOKING_DATES_UNAVAILABLE",
                "message": "One or more selected dates are unavailable.",
                "details": {
                  "unavailable_dates": ["2027-06-11", " 2027-06-12 ", "2027-06-11"]
                }
              }
            }
            """
        let conflictClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            let response = try makeBookingHTTPResponse(url: url, statusCode: 409)
            return (Data(conflictJSON.utf8), response)
        }

        do {
            _ = try await conflictClient.createBookingRequest(
                bearerToken: "token",
                payload: CreateBookingPayload(
                    listingID: sampleBookingListingID,
                    checkIn: "2027-06-10",
                    checkOut: "2027-06-13",
                    guestsCount: 2
                )
            )
            Issue.record("Expected BookingError.conflict")
        } catch let error as BookingError {
            #expect(
                error
                    == .conflict(
                        message: "One or more selected dates are unavailable.",
                        unavailableDates: ["2027-06-11", "2027-06-12"]
                    )
            )
            #expect(error.unavailableDates == ["2027-06-11", "2027-06-12"])
        }

        let forbiddenJSON = """
            {
              "error": {
                "code": "SELF_BOOKING_NOT_ALLOWED",
                "message": "You cannot book your own listing."
              }
            }
            """
        let forbiddenClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            let response = try makeBookingHTTPResponse(url: url, statusCode: 403)
            return (Data(forbiddenJSON.utf8), response)
        }

        await #expect(
            throws: BookingError.forbidden(message: "You cannot book your own listing.")
        ) {
            _ = try await forbiddenClient.createBookingRequest(
                bearerToken: "token",
                payload: CreateBookingPayload(
                    listingID: sampleBookingListingID,
                    checkIn: "2027-06-10",
                    checkOut: "2027-06-13",
                    guestsCount: 2
                )
            )
        }

        let missingTokenRepo = RemoteBookingRepository(
            apiClient: conflictClient,
            tokenStore: StaticTokenStore(token: nil)
        )
        await #expect(throws: BookingError.unauthorized) {
            _ = try await missingTokenRepo.fetchGuestTrips()
        }

        let offlineClient = APIClient(baseURL: baseURL) { _ in
            throw URLError(.cannotConnectToHost)
        }
        await #expect(throws: BookingError.networkUnavailable) {
            _ = try await offlineClient.fetchGuestTrips(bearerToken: "token")
        }
    }

    @Test("fetchGuestBookingDetail rejects unsafe booking IDs before hitting network")
    func fetchGuestBookingDetailRejectsUnsafeID() async throws {
        let baseURL = try makeBookingBaseURL()
        let client = APIClient(baseURL: baseURL) { _ in
            Issue.record("Network should not be called for unsafe booking ID")
            throw URLError(.badURL)
        }

        await #expect(throws: BookingError.invalidResponse) {
            _ = try await client.fetchGuestBookingDetail(
                bearerToken: "token",
                id: "../trips"
            )
        }
        await #expect(throws: BookingError.invalidResponse) {
            _ = try await client.fetchGuestBookingCancelPreview(
                bearerToken: "token",
                id: "../cancel-preview"
            )
        }
        await #expect(throws: BookingError.invalidResponse) {
            _ = try await client.cancelGuestBooking(
                bearerToken: "token",
                id: "bad/id"
            )
        }
    }

    @Test("fetchGuestTrips supports optional group query parameter")
    func fetchGuestTripsSendsOptionalGroupQuery() async throws {
        let baseURL = try makeBookingBaseURL()
        let captured = CapturedBookingRequestBox()
        let trip = makeSampleGuestBookingSummary(status: .confirmed)
        let responseBody = try JSONEncoder().encode(GuestTripsResponse(trips: [trip]))

        let client = APIClient(baseURL: baseURL) { request in
            await captured.store(request)
            let url = try #require(request.url)
            let response = try makeBookingHTTPResponse(url: url, statusCode: 200)
            return (responseBody, response)
        }

        let grouped = try await client.fetchGuestTrips(bearerToken: "guest-token", group: .upcoming)
        #expect(grouped.trips == [trip])
        let groupedReq = try #require(await captured.request)
        #expect(groupedReq.httpMethod == "GET")
        #expect(groupedReq.url?.path == "/api/v1/bookings/trips")
        #expect(groupedReq.url?.query == "group=upcoming")
        #expect(groupedReq.value(forHTTPHeaderField: "Authorization") == "Bearer guest-token")
        #expect(groupedReq.httpShouldHandleCookies == false)

        _ = try await client.fetchGuestTrips(bearerToken: "guest-token")
        let allReq = try #require(await captured.request)
        #expect(allReq.url?.path == "/api/v1/bookings/trips")
        #expect(allReq.url?.query == nil)
    }

    @Test(
        "RemoteBookingRepository fetches cancel preview and cancels guest booking with optional trimmed reason"
    )
    func remoteBookingRepositoryCancelPreviewAndCancel() async throws {
        let baseURL = try makeBookingBaseURL()
        let captured = CapturedBookingRequestBox()
        let expectedPreview = CancelBookingPreview(
            bookingID: sampleBookingID,
            status: .confirmed,
            cancellationPolicy: .flexible,
            cancelPenaltyType: .freeCancel,
            cancelPenaltyCents: 0,
            totalPriceCents: 38_500,
            nightlyPriceSnapshotCents: 12_000,
            freeCancelDeadline: "2027-06-09T00:00:00.000Z",
            evaluatedAt: "2027-06-07T10:00:00.000Z"
        )
        let previewData = try JSONEncoder().encode(
            CancelBookingPreviewResponse(preview: expectedPreview)
        )
        let cancelledBooking = GuestBookingDetail(
            id: sampleBookingID,
            listingID: sampleBookingListingID,
            guestID: sampleBookingGuestID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            nights: 3,
            guestsCount: 2,
            nightlyPriceSnapshotCents: 12_000,
            cleaningFeeSnapshotCents: 2_500,
            totalPriceCents: 38_500,
            cancellationPolicySnapshot: .flexible,
            status: .cancelledByGuest,
            expiresAt: "2027-06-09T14:30:00.000Z",
            createdAt: "2027-06-08T14:30:00.000Z",
            listing: makeSampleBookingListingSummary(),
            host: makeSampleBookingHost(),
            cancelReason: "Plans changed.",
            cancelPenaltyType: .freeCancel,
            cancelPenaltyCents: 0,
            cancelledAt: "2027-06-07T10:05:00.000Z",
            updatedAt: "2027-06-07T10:05:00.000Z"
        )
        let cancelData = try JSONEncoder().encode(
            BookingRequestResponse(booking: cancelledBooking)
        )

        let client = APIClient(baseURL: baseURL) { request in
            await captured.store(request)
            let url = try #require(request.url)
            let response = try makeBookingHTTPResponse(url: url, statusCode: 200)
            if url.path.hasSuffix("/cancel-preview") {
                return (previewData, response)
            }
            return (cancelData, response)
        }
        let repo = RemoteBookingRepository(
            apiClient: client,
            tokenStore: StaticTokenStore(token: "guest-token")
        )

        let preview = try await repo.fetchGuestBookingCancelPreview(id: sampleBookingID)
        #expect(preview == expectedPreview)
        let previewReq = try #require(await captured.request)
        #expect(previewReq.httpMethod == "GET")
        #expect(previewReq.url?.path == "/api/v1/bookings/\(sampleBookingID)/cancel-preview")
        #expect(previewReq.value(forHTTPHeaderField: "Authorization") == "Bearer guest-token")
        #expect(previewReq.httpShouldHandleCookies == false)

        let cancelledWithReason = try await repo.cancelGuestBooking(
            id: sampleBookingID,
            reason: "  Plans changed.  "
        )
        #expect(cancelledWithReason.status == .cancelledByGuest)
        #expect(cancelledWithReason.cancelPenaltyType == .freeCancel)
        #expect(cancelledWithReason.cancelPenaltyCents == 0)
        #expect(cancelledWithReason.hasUnlockedAddress == false)
        let cancelReq = try #require(await captured.request)
        #expect(cancelReq.httpMethod == "POST")
        #expect(cancelReq.url?.path == "/api/v1/bookings/\(sampleBookingID)/cancel")
        let sentBody = try #require(cancelReq.httpBody)
        let decodedPayload = try JSONDecoder().decode(
            GuestCancelBookingPayload.self,
            from: sentBody
        )
        #expect(decodedPayload.cancelReason == "Plans changed.")

        // Blank or omitted reason omits the request body cleanly.
        _ = try await repo.cancelGuestBooking(id: sampleBookingID, reason: "   ")
        let blankReq = try #require(await captured.request)
        #expect(blankReq.httpBody == nil)

        let anyRepo: any BookingRepository = repo
        _ = try await anyRepo.cancelGuestBooking(id: sampleBookingID)
        let defaultReq = try #require(await captured.request)
        #expect(defaultReq.httpBody == nil)
    }

    @Test("Guest cancel preview and cancel map 400, 409, 401, and offline network errors")
    func guestCancelMapsErrorResponses() async throws {
        let baseURL = try makeBookingBaseURL()
        let invalidStateJSON = """
            {
              "error": {
                "code": "BOOKING_INVALID_STATE",
                "message": "Completed bookings cannot be cancelled.",
                "details": { "status": "completed" }
              }
            }
            """
        let conflictClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (
                Data(invalidStateJSON.utf8),
                try makeBookingHTTPResponse(url: url, statusCode: 409)
            )
        }

        do {
            _ = try await conflictClient.fetchGuestBookingCancelPreview(
                bearerToken: "guest-token",
                id: sampleBookingID
            )
            Issue.record("Expected BookingError.conflict")
        } catch let error as BookingError {
            #expect(error.errorCode == "BOOKING_INVALID_STATE")
            #expect(error.statusCode == 409)
            #expect(error.userMessage == "Completed bookings cannot be cancelled.")
        }

        let validationJSON = """
            {
              "error": {
                "code": "VALIDATION_ERROR",
                "message": "Validation failed.",
                "details": {
                  "issues": [
                    { "path": "cancel_reason", "message": "Reason must be 500 characters or fewer." }
                  ]
                }
              }
            }
            """
        let validationClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (
                Data(validationJSON.utf8),
                try makeBookingHTTPResponse(url: url, statusCode: 400)
            )
        }

        do {
            _ = try await validationClient.cancelGuestBooking(
                bearerToken: "guest-token",
                id: sampleBookingID,
                payload: GuestCancelBookingPayload(cancelReason: String(repeating: "a", count: 501))
            )
            Issue.record("Expected BookingError.serverError")
        } catch let error as BookingError {
            #expect(error.statusCode == 400)
            #expect(error.errorCode == "VALIDATION_ERROR")
            #expect(error.fieldErrors["cancel_reason"] == "Reason must be 500 characters or fewer.")
        }

        let missingTokenRepo = RemoteBookingRepository(
            apiClient: conflictClient,
            tokenStore: StaticTokenStore(token: nil)
        )
        await #expect(throws: BookingError.unauthorized) {
            _ = try await missingTokenRepo.fetchGuestBookingCancelPreview(id: sampleBookingID)
        }
        await #expect(throws: BookingError.unauthorized) {
            _ = try await missingTokenRepo.cancelGuestBooking(id: sampleBookingID)
        }

        let offlineClient = APIClient(baseURL: baseURL) { _ in
            throw URLError(.notConnectedToInternet)
        }
        await #expect(throws: BookingError.networkUnavailable) {
            _ = try await offlineClient.cancelGuestBooking(
                bearerToken: "guest-token",
                id: sampleBookingID
            )
        }
    }
}

@Suite("BookingRequestViewModel")
@MainActor
struct BookingRequestViewModelTests {
    @Test("Rejects guest notes longer than 500 characters without calling repository")
    func validatesGuestNoteMaxLength() async throws {
        let repo = FakeBookingRepository(baseURL: try makeBookingBaseURL())
        let viewModel = BookingRequestViewModel(repository: repo)
        viewModel.guestNoteInput = String(repeating: "a", count: 501)

        await viewModel.submit(
            listingID: sampleBookingListingID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            guestsCount: 2
        )

        #expect(viewModel.validationError == "Guest note must be 500 characters or fewer.")
        #expect(viewModel.submitError == nil)
        #expect(viewModel.canRetry == false)
        #expect(await repo.createCalls.isEmpty)
    }

    @Test("Submits valid request, trims note, and records created booking")
    func submitsValidBookingRequest() async throws {
        let repo = FakeBookingRepository(baseURL: try makeBookingBaseURL())
        let expected = makeSampleGuestBookingDetail(guestNote: "Early check-in if possible.")
        await repo.enqueueCreate(.success(expected))

        let viewModel = BookingRequestViewModel(repository: repo)
        viewModel.guestNoteInput = "  Early check-in if possible.  "

        await viewModel.submit(
            listingID: sampleBookingListingID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            guestsCount: 2
        )

        #expect(viewModel.createdBooking == expected)
        #expect(viewModel.validationError == nil)
        #expect(viewModel.submitError == nil)
        #expect(viewModel.isSubmitting == false)
        #expect(viewModel.canRetry == false)

        let calls = await repo.createCalls
        #expect(calls.count == 1)
        #expect(calls[0].guestNote == "Early check-in if possible.")

        viewModel.resetCreatedBooking()
        #expect(viewModel.createdBooking == nil)
    }

    @Test("Surfaces 403 self-booking and 409 conflict with unavailableDates without retry")
    func handlesSelfBookingAndDateConflict() async throws {
        let repo = FakeBookingRepository(baseURL: try makeBookingBaseURL())
        await repo.enqueueCreate(
            .failure(BookingError.forbidden(message: "You cannot book your own listing."))
        )
        await repo.enqueueCreate(
            .failure(
                BookingError.conflict(
                    message: "Selected dates are no longer available.",
                    unavailableDates: ["2027-06-11", "2027-06-12"]
                )
            )
        )

        let viewModel = BookingRequestViewModel(repository: repo)
        await viewModel.submit(
            listingID: sampleBookingListingID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            guestsCount: 2
        )

        #expect(viewModel.submitError == "You cannot book your own listing.")
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)
        #expect(viewModel.unavailableDates.isEmpty)

        await viewModel.submit(
            listingID: sampleBookingListingID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            guestsCount: 2
        )

        #expect(viewModel.submitError == "Selected dates are no longer available.")
        #expect(viewModel.unavailableDates == ["2027-06-11", "2027-06-12"])
        #expect(viewModel.canRetry == false)
    }

    @Test("Preserves payload on network error so Retry succeeds")
    func retriesAfterNetworkError() async throws {
        let repo = FakeBookingRepository(baseURL: try makeBookingBaseURL())
        let expected = makeSampleGuestBookingDetail(guestNote: nil)
        await repo.enqueueCreate(.failure(BookingError.networkUnavailable))
        await repo.enqueueCreate(.success(expected))

        let viewModel = BookingRequestViewModel(repository: repo)
        viewModel.guestNoteInput = "   "

        await viewModel.submit(
            listingID: sampleBookingListingID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            guestsCount: 2
        )

        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)
        #expect(viewModel.createdBooking == nil)

        await viewModel.retryLastAction()

        #expect(viewModel.createdBooking == expected)
        #expect(viewModel.submitError == nil)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)

        let calls = await repo.createCalls
        #expect(calls.count == 2)
        #expect(calls[0].guestNote == nil)
        #expect(calls[1] == calls[0])
    }

    @Test("Ignores duplicate submit calls while a request is already in flight")
    func ignoresConcurrentDuplicateSubmit() async throws {
        let repo = FakeBookingRepository(baseURL: try makeBookingBaseURL())
        let expected = makeSampleGuestBookingDetail()
        await repo.setCreateHandler { _ in
            try await Task.sleep(for: .milliseconds(40))
            return expected
        }

        let viewModel = BookingRequestViewModel(repository: repo)

        async let firstSubmit: Void = viewModel.submit(
            listingID: sampleBookingListingID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            guestsCount: 2
        )
        await Task.yield()
        await viewModel.submit(
            listingID: sampleBookingListingID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            guestsCount: 2
        )
        await firstSubmit

        #expect(await repo.createCalls.count == 1)
        #expect(viewModel.createdBooking == expected)
    }
}

@Suite("TripsViewModel and TripDetailViewModel")
@MainActor
struct TripsViewModelsTests {
    @Test("TripsViewModel loads trips, handles empty state, prepends/updates, and retries")
    func tripsViewModelLifecycleAndRetry() async throws {
        let baseURL = try makeBookingBaseURL()
        let repo = FakeBookingRepository(baseURL: baseURL)
        let firstTrip = makeSampleGuestBookingSummary(id: "booking-1")
        await repo.enqueueTrips(.success([]))
        await repo.enqueueTrips(.failure(BookingError.networkUnavailable))
        await repo.enqueueTrips(.success([firstTrip]))

        let viewModel = TripsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()
        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.trips.isEmpty)
        #expect(await repo.tripsCallCount == 1)

        // Subsequent initial load is skipped once hasLoaded is true.
        await viewModel.loadInitialIfNeeded()
        #expect(await repo.tripsCallCount == 1)

        // Refresh failure surfaces network error with Retry.
        await viewModel.refresh()
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)

        await viewModel.retry()
        #expect(viewModel.trips == [firstTrip])
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)

        // Prepending a newly created booking inserts at index 0; updating replaces in place.
        let newerDetail = makeSampleGuestBookingDetail(id: "booking-2", status: .pending)
        viewModel.prependOrUpdate(from: newerDetail)
        #expect(viewModel.trips.map(\.id) == ["booking-2", "booking-1"])

        let updatedDetail = makeSampleGuestBookingDetail(id: "booking-1", status: .confirmed)
        viewModel.prependOrUpdate(from: updatedDetail)
        #expect(viewModel.trips.map(\.id) == ["booking-2", "booking-1"])
        #expect(viewModel.trips[1].status == .confirmed)

        #expect(
            viewModel.resolveMediaURL(path: "/uploads/listings/cover.jpg")?.absoluteString
                == "http://127.0.0.1:23313/uploads/listings/cover.jpg"
        )
    }

    @Test("TripDetailViewModel honors initial booking and supports refresh")
    func tripDetailInitialBookingAndRefresh() async throws {
        let repo = FakeBookingRepository(baseURL: try makeBookingBaseURL())
        let initial = makeSampleGuestBookingDetail(status: .pending)
        let refreshed = makeSampleGuestBookingDetail(status: .confirmed)
        await repo.enqueueDetail(.success(refreshed))

        let viewModel = TripDetailViewModel(
            bookingID: initial.id,
            repository: repo,
            initialBooking: initial
        )

        await viewModel.loadIfNeeded()
        #expect(viewModel.booking == initial)
        #expect(await repo.detailCalls.isEmpty)

        await viewModel.refresh()
        #expect(viewModel.booking == refreshed)
        #expect(await repo.detailCalls == [initial.id])
    }

    @Test("TripDetailViewModel loads remote detail and handles 403, 404, and network Retry")
    func tripDetailRemoteErrorsAndRetry() async throws {
        let repo = FakeBookingRepository(baseURL: try makeBookingBaseURL())
        let expected = makeSampleGuestBookingDetail()
        await repo.enqueueDetail(.failure(BookingError.networkUnavailable))
        await repo.enqueueDetail(.success(expected))
        await repo.enqueueDetail(
            .failure(BookingError.forbidden(message: "You do not have access to this booking."))
        )
        await repo.enqueueDetail(.failure(BookingError.notFound))

        let viewModel = TripDetailViewModel(bookingID: expected.id, repository: repo)
        await viewModel.loadIfNeeded()
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)
        #expect(viewModel.booking == nil)

        await viewModel.retry()
        #expect(viewModel.booking == expected)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNotFound == false)
        #expect(viewModel.isForbidden == false)

        await viewModel.refresh()
        #expect(viewModel.isForbidden == true)
        #expect(viewModel.booking == nil)
        #expect(viewModel.canRetry == false)

        await viewModel.refresh()
        #expect(viewModel.isNotFound == true)
        #expect(viewModel.booking == nil)
        #expect(viewModel.canRetry == false)
    }

    @Test("TripDetailViewModel ignores mismatched initialBooking and treats cancellation silently")
    func tripDetailMismatchedInitialAndCancellation() async throws {
        let repo = FakeBookingRepository(baseURL: try makeBookingBaseURL())
        let otherBooking = makeSampleGuestBookingDetail(id: "other-booking-id")
        await repo.enqueueDetail(.failure(CancellationError()))
        await repo.enqueueTrips(.failure(CancellationError()))

        let detailVM = TripDetailViewModel(
            bookingID: sampleBookingID,
            repository: repo,
            initialBooking: otherBooking
        )
        #expect(detailVM.booking == nil)
        #expect(detailVM.hasLoaded == false)

        await detailVM.loadIfNeeded()
        #expect(detailVM.bannerError == nil)
        #expect(detailVM.isLoading == false)

        let tripsVM = TripsViewModel(repository: repo)
        await tripsVM.loadInitialIfNeeded()
        #expect(tripsVM.bannerError == nil)
        #expect(tripsVM.isLoading == false)
    }

    @Test("TripsViewModel filters all 7 booking statuses across 5 groups and computes group counts")
    func tripsViewModelFiveGroupFilteringAndCounts() async throws {
        let repo = FakeBookingRepository(baseURL: try makeBookingBaseURL())
        let pending = makeSampleGuestBookingSummary(id: "trip-pending", status: .pending)
        let confirmed = makeSampleGuestBookingSummary(id: "trip-confirmed", status: .confirmed)
        let completed = makeSampleGuestBookingSummary(id: "trip-completed", status: .completed)
        let guestCancelled = makeSampleGuestBookingSummary(
            id: "trip-guest-cancel",
            status: .cancelledByGuest
        )
        let hostCancelled = makeSampleGuestBookingSummary(
            id: "trip-host-cancel",
            status: .cancelledByHost
        )
        let declined = makeSampleGuestBookingSummary(id: "trip-declined", status: .declined)
        let expired = makeSampleGuestBookingSummary(id: "trip-expired", status: .expired)
        await repo.enqueueTrips(
            .success([
                pending, confirmed, completed, guestCancelled, hostCancelled, declined, expired,
            ])
        )

        #expect(
            TripsFilter.allCases.map(\.displayLabel) == [
                "All", "Pending", "Upcoming", "Completed", "Cancelled",
            ]
        )
        #expect(TripsFilter.all.statusGroup == nil)
        #expect(TripsFilter.pending.statusGroup == .pending)
        #expect(TripsFilter.upcoming.statusGroup == .upcoming)
        #expect(TripsFilter.completed.statusGroup == .completed)
        #expect(TripsFilter.cancelled.statusGroup == .cancelled)

        let viewModel = TripsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        #expect(viewModel.trips.count == 7)
        #expect(viewModel.pendingCount == 1)
        #expect(viewModel.upcomingCount == 1)
        #expect(viewModel.completedCount == 1)
        #expect(viewModel.cancelledCount == 4)
        #expect(viewModel.filteredTrips.count == 7)

        viewModel.selectedFilter = .pending
        #expect(viewModel.filteredTrips.map(\.id) == ["trip-pending"])

        viewModel.selectedFilter = .upcoming
        #expect(viewModel.filteredTrips.map(\.id) == ["trip-confirmed"])

        viewModel.selectedFilter = .completed
        #expect(viewModel.filteredTrips.map(\.id) == ["trip-completed"])

        viewModel.selectedFilter = .cancelled
        #expect(
            viewModel.filteredTrips.map(\.id) == [
                "trip-guest-cancel", "trip-host-cancel", "trip-declined", "trip-expired",
            ]
        )
    }

    @Test(
        "TripDetailViewModel previews cancellation, validates optional reason, and cancels pending and confirmed bookings"
    )
    func tripDetailCancelPreviewValidationAndSubmit() async throws {
        let repo = FakeBookingRepository(baseURL: try makeBookingBaseURL())
        let pendingBooking = makeSampleGuestBookingDetail(status: .pending)
        let freePreview = CancelBookingPreview(
            bookingID: pendingBooking.id,
            status: .pending,
            cancellationPolicy: .moderate,
            cancelPenaltyType: .freeCancel,
            cancelPenaltyCents: 0,
            totalPriceCents: 38_500,
            nightlyPriceSnapshotCents: 12_000,
            freeCancelDeadline: nil,
            evaluatedAt: "2027-06-08T15:00:00.000Z"
        )
        let cancelledPending = GuestBookingDetail(
            id: pendingBooking.id,
            listingID: sampleBookingListingID,
            guestID: sampleBookingGuestID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            nights: 3,
            guestsCount: 2,
            nightlyPriceSnapshotCents: 12_000,
            cleaningFeeSnapshotCents: 2_500,
            totalPriceCents: 38_500,
            cancellationPolicySnapshot: .moderate,
            status: .cancelledByGuest,
            expiresAt: "2027-06-09T14:30:00.000Z",
            createdAt: "2027-06-08T14:30:00.000Z",
            listing: makeSampleBookingListingSummary(),
            host: makeSampleBookingHost(),
            cancelReason: "Flight changed.",
            cancelPenaltyType: .freeCancel,
            cancelPenaltyCents: 0,
            cancelledAt: "2027-06-08T15:05:00.000Z",
            updatedAt: "2027-06-08T15:05:00.000Z"
        )

        await repo.enqueueCancelPreview(.success(freePreview))
        await repo.enqueueCancel(.success(cancelledPending))

        let pendingVM = TripDetailViewModel(
            bookingID: pendingBooking.id,
            repository: repo,
            initialBooking: pendingBooking
        )
        #expect(pendingVM.canCancelBooking == true)

        await pendingVM.beginCancel()
        #expect(pendingVM.isCancelFlowPresented == true)
        #expect(pendingVM.isLoadingCancelPreview == false)
        #expect(pendingVM.cancelPreview == freePreview)

        pendingVM.cancelReasonInput = String(repeating: "a", count: 501)
        await pendingVM.submitCancel()
        #expect(
            pendingVM.cancelValidationError
                == "Cancellation reason must be 500 characters or fewer."
        )
        #expect(await repo.cancelCalls.isEmpty)

        pendingVM.cancelReasonInput = "Bad\0input"
        await pendingVM.submitCancel()
        #expect(
            pendingVM.cancelValidationError
                == "Cancellation reason contains unsupported characters."
        )
        #expect(await repo.cancelCalls.isEmpty)

        pendingVM.cancelReasonInput = "  Flight changed.  "
        await pendingVM.submitCancel()

        #expect(pendingVM.isCancelFlowPresented == false)
        #expect(pendingVM.cancelPreview == nil)
        #expect(pendingVM.cancelReasonInput.isEmpty)
        #expect(pendingVM.cancelValidationError == nil)
        #expect(pendingVM.booking?.status == .cancelledByGuest)
        #expect(pendingVM.canCancelBooking == false)
        #expect(
            pendingVM.cancelInfoMessage
                == "Booking cancelled. Free cancellation · $0 reference fee."
        )

        let cancelCalls = await repo.cancelCalls
        #expect(cancelCalls.count == 1)
        #expect(cancelCalls[0].id == pendingBooking.id)
        #expect(cancelCalls[0].reason == "Flight changed.")

        // Confirmed late cancellation clears unlocked address and reports penalty fee.
        let confirmedBooking = GuestBookingDetail(
            id: sampleBookingID,
            listingID: sampleBookingListingID,
            guestID: sampleBookingGuestID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            nights: 3,
            guestsCount: 2,
            nightlyPriceSnapshotCents: 12_000,
            cleaningFeeSnapshotCents: 2_500,
            totalPriceCents: 38_500,
            cancellationPolicySnapshot: .moderate,
            status: .confirmed,
            expiresAt: "2027-06-09T14:30:00.000Z",
            createdAt: "2027-06-01T14:30:00.000Z",
            listing: makeSampleBookingListingSummary(),
            host: makeSampleBookingHost(),
            confirmedAt: "2027-06-01T16:00:00.000Z",
            updatedAt: "2027-06-01T16:00:00.000Z",
            fullAddress: "742 Valencia St, Apt 4B",
            checkInInstructions: "Door code 4821"
        )
        let latePreview = CancelBookingPreview(
            bookingID: confirmedBooking.id,
            status: .confirmed,
            cancellationPolicy: .moderate,
            cancelPenaltyType: .lateCancel,
            cancelPenaltyCents: 19_250,
            totalPriceCents: 38_500,
            nightlyPriceSnapshotCents: 12_000,
            freeCancelDeadline: "2027-06-05T00:00:00.000Z",
            evaluatedAt: "2027-06-08T15:00:00.000Z"
        )
        let cancelledConfirmed = GuestBookingDetail(
            id: confirmedBooking.id,
            listingID: sampleBookingListingID,
            guestID: sampleBookingGuestID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            nights: 3,
            guestsCount: 2,
            nightlyPriceSnapshotCents: 12_000,
            cleaningFeeSnapshotCents: 2_500,
            totalPriceCents: 38_500,
            cancellationPolicySnapshot: .moderate,
            status: .cancelledByGuest,
            expiresAt: "2027-06-09T14:30:00.000Z",
            createdAt: "2027-06-01T14:30:00.000Z",
            listing: makeSampleBookingListingSummary(),
            host: makeSampleBookingHost(),
            cancelPenaltyType: .lateCancel,
            cancelPenaltyCents: 19_250,
            confirmedAt: "2027-06-01T16:00:00.000Z",
            cancelledAt: "2027-06-08T15:10:00.000Z",
            updatedAt: "2027-06-08T15:10:00.000Z"
        )

        await repo.enqueueCancelPreview(.success(latePreview))
        await repo.enqueueCancel(.success(cancelledConfirmed))

        let confirmedVM = TripDetailViewModel(
            bookingID: confirmedBooking.id,
            repository: repo,
            initialBooking: confirmedBooking
        )
        #expect(confirmedVM.canCancelBooking == true)
        await confirmedVM.beginCancel()
        confirmedVM.cancelReasonInput = "   "
        await confirmedVM.submitCancel()

        #expect(confirmedVM.booking?.status == .cancelledByGuest)
        #expect(confirmedVM.booking?.hasUnlockedAddress == false)
        #expect(
            confirmedVM.cancelInfoMessage
                == "Booking cancelled. Late cancellation · $192.50 reference fee."
        )
        #expect(await repo.cancelCalls.last?.reason == nil)
    }

    @Test("TripDetailViewModel handles 409 conflict with auto-refresh and network Retry on cancel")
    func tripDetailCancelHandlesConflictNetworkRetryAndRefreshStaleness() async throws {
        let repo = FakeBookingRepository(baseURL: try makeBookingBaseURL())
        let pending = makeSampleGuestBookingDetail(status: .pending)
        let expiredServer = makeSampleGuestBookingDetail(status: .expired)
        let preview = CancelBookingPreview(
            bookingID: pending.id,
            status: .pending,
            cancellationPolicy: .flexible,
            cancelPenaltyType: .freeCancel,
            cancelPenaltyCents: 0,
            totalPriceCents: 38_500,
            nightlyPriceSnapshotCents: 12_000,
            freeCancelDeadline: nil,
            evaluatedAt: "2027-06-08T15:00:00.000Z"
        )
        let cancelled = makeSampleGuestBookingDetail(status: .cancelledByGuest)

        // 1) Preview 409 closes cancel flow, refreshes detail, and preserves banner error.
        await repo.enqueueCancelPreview(
            .failure(
                BookingError.conflict(
                    message: "This booking request has expired.",
                    code: "BOOKING_EXPIRED"
                )
            )
        )
        await repo.enqueueDetail(.success(expiredServer))

        let conflictVM = TripDetailViewModel(
            bookingID: pending.id,
            repository: repo,
            initialBooking: pending
        )
        await conflictVM.beginCancel()
        #expect(conflictVM.isCancelFlowPresented == false)
        #expect(conflictVM.cancelPreview == nil)
        #expect(conflictVM.cancelBannerError == "This booking request has expired.")
        #expect(conflictVM.canRetryCancel == false)
        #expect(conflictVM.booking?.status == .expired)
        #expect(conflictVM.canCancelBooking == false)

        // 2) Preview network error -> Retry -> Submit 400 field error -> Submit network error -> Retry -> Success.
        await repo.enqueueCancelPreview(.failure(BookingError.networkUnavailable))
        await repo.enqueueCancelPreview(.success(preview))
        await repo.enqueueCancel(
            .failure(
                BookingError.serverError(
                    statusCode: 400,
                    code: "VALIDATION_ERROR",
                    message: "Validation failed.",
                    fieldErrors: ["cancel_reason": "Reason is invalid."]
                )
            )
        )
        await repo.enqueueCancel(.failure(BookingError.networkUnavailable))
        await repo.enqueueCancel(.success(cancelled))

        let retryVM = TripDetailViewModel(
            bookingID: pending.id,
            repository: repo,
            initialBooking: pending
        )
        await retryVM.beginCancel()
        #expect(retryVM.isCancelFlowPresented == true)
        #expect(retryVM.isCancelNetworkError == true)
        #expect(retryVM.canRetryCancel == true)

        await retryVM.retryCancelAction()
        #expect(retryVM.cancelPreview == preview)
        #expect(retryVM.cancelBannerError == nil)
        #expect(retryVM.isCancelNetworkError == false)

        retryVM.cancelReasonInput = "Change of itinerary"
        await retryVM.submitCancel()
        #expect(retryVM.cancelValidationError == "Reason is invalid.")
        #expect(retryVM.cancelBannerError == nil)
        #expect(retryVM.canRetryCancel == false)

        await retryVM.submitCancel()
        #expect(retryVM.isCancelNetworkError == true)
        #expect(retryVM.canRetryCancel == true)

        await retryVM.retryCancelAction()
        #expect(retryVM.booking?.status == .cancelledByGuest)
        #expect(retryVM.isCancelFlowPresented == false)
        #expect(retryVM.cancelBannerError == nil)
        #expect(retryVM.canRetryCancel == false)

        // 3) Manual refresh drops stale preview; dismissCancel clears retry state.
        let confirmed = makeSampleGuestBookingDetail(status: .confirmed)
        await repo.enqueueCancelPreview(.success(preview))
        await repo.enqueueDetail(.success(confirmed))
        await repo.enqueueCancelPreview(.failure(BookingError.networkUnavailable))

        let stalenessVM = TripDetailViewModel(
            bookingID: pending.id,
            repository: repo,
            initialBooking: pending
        )
        await stalenessVM.beginCancel()
        #expect(stalenessVM.cancelPreview == preview)
        await stalenessVM.refresh()
        #expect(stalenessVM.cancelPreview == nil)
        #expect(stalenessVM.isCancelFlowPresented == false)

        await stalenessVM.beginCancel()
        #expect(stalenessVM.canRetryCancel == true)
        stalenessVM.dismissCancel()
        #expect(stalenessVM.isCancelFlowPresented == false)
        #expect(stalenessVM.cancelBannerError == nil)
        #expect(stalenessVM.canRetryCancel == false)
    }

    @Test(
        "TripDetailViewModel ignores stale in-flight refresh that finishes after cancel succeeds"
    )
    func tripDetailCancelSupersedesOlderInFlightRefresh() async throws {
        let repo = FakeBookingRepository(baseURL: try makeBookingBaseURL())
        let confirmed = makeSampleGuestBookingDetail(status: .confirmed)
        let preview = CancelBookingPreview(
            bookingID: confirmed.id,
            status: .confirmed,
            cancellationPolicy: .flexible,
            cancelPenaltyType: .freeCancel,
            cancelPenaltyCents: 0,
            totalPriceCents: 38_500,
            nightlyPriceSnapshotCents: 12_000,
            freeCancelDeadline: "2027-06-09T00:00:00.000Z",
            evaluatedAt: "2027-06-07T10:00:00.000Z"
        )
        let cancelled = makeSampleGuestBookingDetail(status: .cancelledByGuest)

        await repo.enqueueCancelPreview(.success(preview))
        await repo.enqueueCancel(.success(cancelled))
        await repo.setDetailHandler { _ in
            try await Task.sleep(for: .milliseconds(40))
            return confirmed
        }

        let viewModel = TripDetailViewModel(
            bookingID: confirmed.id,
            repository: repo,
            initialBooking: confirmed
        )
        await viewModel.beginCancel()

        async let slowRefresh: Void = viewModel.refresh()
        await Task.yield()
        await viewModel.submitCancel()
        await slowRefresh

        #expect(viewModel.booking?.status == .cancelledByGuest)
        #expect(viewModel.isLoading == false)
        #expect(viewModel.isCancelFlowPresented == false)
        #expect(viewModel.canCancelBooking == false)
    }
}
