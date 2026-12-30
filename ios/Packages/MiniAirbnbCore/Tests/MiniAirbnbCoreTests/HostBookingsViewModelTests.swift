import Foundation
import MiniAirbnbCore
import Testing

private let hostTestBookingID1 = "44444444-4444-4444-8444-444444444441"
private let hostTestBookingID2 = "44444444-4444-4444-8444-444444444442"
private let hostTestBookingID3 = "44444444-4444-4444-8444-444444444443"
private let hostTestBookingID4 = "44444444-4444-4444-8444-444444444444"
private let hostTestListingID1 = "22222222-2222-4222-8222-222222222221"
private let hostTestListingID2 = "22222222-2222-4222-8222-222222222222"
private let hostTestGuestID = "11111111-1111-4111-8111-111111111111"

private func makeHostTestBaseURL() throws -> URL {
    try #require(URL(string: "http://127.0.0.1:23313"))
}

private func makeHostTestHTTPResponse(url: URL, statusCode: Int) throws -> HTTPURLResponse {
    try #require(
        HTTPURLResponse(
            url: url,
            statusCode: statusCode,
            httpVersion: nil,
            headerFields: ["Content-Type": "application/json"]
        )
    )
}

private func makeHostTestBooking(
    id: String = hostTestBookingID1,
    listingID: String = hostTestListingID1,
    status: BookingStatus = .pending,
    checkIn: String = "2027-07-10",
    checkOut: String = "2027-07-12",
    nights: Int = 2,
    nightlyPriceSnapshotCents: Int = 15_000,
    cleaningFeeSnapshotCents: Int = 3_000,
    guestNote: String? = "Looking forward to staying!",
    hostDeclineReason: String? = nil,
    confirmedAt: String? = nil
) -> HostBookingDetail {
    HostBookingDetail(
        id: id,
        listingID: listingID,
        guestID: hostTestGuestID,
        checkIn: checkIn,
        checkOut: checkOut,
        nights: nights,
        guestsCount: 2,
        nightlyPriceSnapshotCents: nightlyPriceSnapshotCents,
        cleaningFeeSnapshotCents: cleaningFeeSnapshotCents,
        totalPriceCents: nights * nightlyPriceSnapshotCents + cleaningFeeSnapshotCents,
        cancellationPolicySnapshot: .flexible,
        status: status,
        guestNote: guestNote,
        hostDeclineReason: hostDeclineReason,
        cancelReason: nil,
        cancelPenaltyType: nil,
        cancelPenaltyCents: nil,
        expiresAt: "2027-07-09T12:00:00.000Z",
        confirmedAt: confirmedAt,
        cancelledAt: nil,
        createdAt: "2027-07-08T12:00:00.000Z",
        updatedAt: "2027-07-08T12:00:00.000Z",
        listing: BookingListingSummary(
            id: listingID,
            title: "Garden Bungalow",
            propertyType: .house,
            city: "Portland",
            neighborhood: "Hawthorne",
            coverPhotoURL: "/uploads/listings/bungalow.jpg"
        ),
        guest: PublicListingHost(
            id: hostTestGuestID,
            fullName: "Alex Guest",
            avatarURL: "/uploads/avatars/alex.jpg"
        )
    )
}

private struct HostTestTokenStore: TokenStore, Sendable {
    let token: String?

    func readToken() -> String? { token }
    func writeToken(_ token: String) throws {}
    func clearToken() throws {}
}

private actor CapturedHostRequestBox {
    private(set) var requests: [URLRequest] = []

    func append(_ request: URLRequest) {
        requests.append(request)
    }

    var lastRequest: URLRequest? { requests.last }
}

private actor FakeHostBookingRepository: HostBookingRepository {
    nonisolated let apiBaseURL: URL

    var listResponses: [Result<[HostBookingDetail], Error>] = []
    var detailResponses: [Result<HostBookingDetail, Error>] = []
    var confirmResponses: [Result<ConfirmHostBookingResponse, Error>] = []
    var declineResponses: [Result<HostBookingDetail, Error>] = []
    var cancelResponses: [Result<HostBookingDetail, Error>] = []
    var confirmHandler: (@Sendable (String) async throws -> ConfirmHostBookingResponse)?

    private(set) var listCalls: [BookingStatus?] = []
    private(set) var detailCalls: [String] = []
    private(set) var confirmCalls: [String] = []
    private(set) var declineCalls: [(id: String, reason: String?)] = []
    private(set) var cancelCalls: [(id: String, reason: String)] = []

    init(baseURL: URL) {
        self.apiBaseURL = baseURL
    }

    nonisolated func resolveMediaURL(path: String?) -> URL? {
        guard let path else {
            return nil
        }
        return APIClient(baseURL: apiBaseURL).resolveMediaURL(path: path)
    }

    func fetchHostBookings(status: BookingStatus?) async throws -> [HostBookingDetail] {
        listCalls.append(status)
        guard !listResponses.isEmpty else {
            throw BookingError.invalidResponse
        }
        return try listResponses.removeFirst().get()
    }

    func fetchHostBookingDetail(id: String) async throws -> HostBookingDetail {
        detailCalls.append(id)
        guard !detailResponses.isEmpty else {
            throw BookingError.invalidResponse
        }
        return try detailResponses.removeFirst().get()
    }

    func confirmHostBooking(id: String) async throws -> ConfirmHostBookingResponse {
        confirmCalls.append(id)
        if let confirmHandler {
            return try await confirmHandler(id)
        }
        guard !confirmResponses.isEmpty else {
            throw BookingError.invalidResponse
        }
        return try confirmResponses.removeFirst().get()
    }

    func declineHostBooking(id: String, reason: String?) async throws -> HostBookingDetail {
        declineCalls.append((id: id, reason: reason))
        guard !declineResponses.isEmpty else {
            throw BookingError.invalidResponse
        }
        return try declineResponses.removeFirst().get()
    }

    func cancelHostBooking(id: String, reason: String) async throws -> HostBookingDetail {
        cancelCalls.append((id: id, reason: reason))
        guard !cancelResponses.isEmpty else {
            throw BookingError.invalidResponse
        }
        return try cancelResponses.removeFirst().get()
    }

    func enqueueList(_ result: Result<[HostBookingDetail], Error>) {
        listResponses.append(result)
    }

    func enqueueConfirm(_ result: Result<ConfirmHostBookingResponse, Error>) {
        confirmResponses.append(result)
    }

    func enqueueDecline(_ result: Result<HostBookingDetail, Error>) {
        declineResponses.append(result)
    }

    func enqueueCancel(_ result: Result<HostBookingDetail, Error>) {
        cancelResponses.append(result)
    }

    func setConfirmHandler(
        _ handler: (@Sendable (String) async throws -> ConfirmHostBookingResponse)?
    ) {
        confirmHandler = handler
    }
}

@Suite("Host booking DTOs and overlap detection")
struct HostBookingModelsTests {
    @Test(
        "HostBookingDetail and ConfirmHostBookingResponse decode OpenAPI JSON without leaking PII")
    func decodeHostBookingOpenAPIPayload() throws {
        let json = """
            {
              "booking": {
                "id": "44444444-4444-4444-8444-444444444441",
                "listing_id": "22222222-2222-4222-8222-222222222221",
                "guest_id": "11111111-1111-4111-8111-111111111111",
                "check_in": "2027-07-10",
                "check_out": "2027-07-13",
                "nights": 3,
                "guests_count": 2,
                "nightly_price_snapshot_cents": 15000,
                "cleaning_fee_snapshot_cents": 3000,
                "total_price_cents": 48000,
                "cancellation_policy_snapshot": "flexible",
                "status": "confirmed",
                "guest_note": "Arriving late evening",
                "host_decline_reason": null,
                "cancel_reason": null,
                "cancel_penalty_type": null,
                "cancel_penalty_cents": null,
                "expires_at": "2027-07-09T12:00:00.000Z",
                "confirmed_at": "2027-07-08T15:00:00.000Z",
                "cancelled_at": null,
                "created_at": "2027-07-08T12:00:00.000Z",
                "updated_at": "2027-07-08T15:00:00.000Z",
                "listing": {
                  "id": "22222222-2222-4222-8222-222222222221",
                  "title": "Garden Bungalow",
                  "property_type": "house",
                  "city": "Portland",
                  "neighborhood": "Hawthorne",
                  "cover_photo_url": "/uploads/listings/bungalow.jpg"
                },
                "guest": {
                  "id": "11111111-1111-4111-8111-111111111111",
                  "full_name": "Alex Guest",
                  "avatar_url": "/uploads/avatars/alex.jpg",
                  "email": "alex@example.com",
                  "phone": "+1-555-0199"
                }
              },
              "auto_declined_count": 2
            }
            """

        let response = try JSONDecoder().decode(
            ConfirmHostBookingResponse.self,
            from: Data(json.utf8)
        )
        #expect(response.autoDeclinedCount == 2)
        #expect(response.booking.id == hostTestBookingID1)
        #expect(response.booking.subtotalCents == 45_000)
        #expect(response.booking.totalPriceCents == 48_000)
        #expect(response.booking.status == .confirmed)
        #expect(response.booking.confirmedAt == "2027-07-08T15:00:00.000Z")
        #expect(response.booking.guest.fullName == "Alex Guest")
        #expect(response.booking.listing.title == "Garden Bungalow")

        let reEncoded = try JSONEncoder().encode(response.booking)
        let reEncodedString = try #require(String(data: reEncoded, encoding: .utf8))
        #expect(!reEncodedString.contains("alex@example.com"))
        #expect(!reEncodedString.contains("+1-555-0199"))
    }

    @Test(
        "BookingOverlapDetector flags overlapping pending dates and allows adjacent half-open ranges"
    )
    func overlapDetectorRespectsHalfOpenRangesAndListingScope() {
        let overlappingA = makeHostTestBooking(
            id: hostTestBookingID1,
            listingID: hostTestListingID1,
            status: .pending,
            checkIn: "2027-07-10",
            checkOut: "2027-07-12"
        )
        let overlappingB = makeHostTestBooking(
            id: hostTestBookingID2,
            listingID: hostTestListingID1,
            status: .pending,
            checkIn: "2027-07-11",
            checkOut: "2027-07-13"
        )
        let adjacentAfterA = makeHostTestBooking(
            id: hostTestBookingID3,
            listingID: hostTestListingID1,
            status: .pending,
            checkIn: "2027-07-12",
            checkOut: "2027-07-14"
        )
        let differentListing = makeHostTestBooking(
            id: hostTestBookingID4,
            listingID: hostTestListingID2,
            status: .pending,
            checkIn: "2027-07-10",
            checkOut: "2027-07-12"
        )
        let confirmedSameDates = makeHostTestBooking(
            id: "44444444-4444-4444-8444-444444444445",
            listingID: hostTestListingID2,
            status: .confirmed,
            checkIn: "2027-07-10",
            checkOut: "2027-07-12"
        )

        // [10, 12) vs [12, 14) on same listing is adjacent, not overlapping.
        #expect(
            BookingOverlapDetector.overlappingPendingIDs(in: [overlappingA, adjacentAfterA]).isEmpty
        )

        // [10, 12) vs [11, 13) overlaps; [11, 13) vs [12, 14) also overlaps; different listing and confirmed do not.
        let detected = BookingOverlapDetector.overlappingPendingIDs(in: [
            overlappingA,
            overlappingB,
            adjacentAfterA,
            differentListing,
            confirmedSameDates,
        ])
        #expect(detected == Set([hostTestBookingID1, hostTestBookingID2, hostTestBookingID3]))
    }

    @Test(
        "HostBookingDetail decodes guest-cancelled penalty fields and host-cancelled null penalties"
    )
    func decodeCancelledHostBookingDetails() throws {
        let guestCancelledJSON = """
            {
              "booking": {
                "id": "44444444-4444-4444-8444-444444444441",
                "listing_id": "22222222-2222-4222-8222-222222222221",
                "guest_id": "11111111-1111-4111-8111-111111111111",
                "check_in": "2027-07-10",
                "check_out": "2027-07-13",
                "nights": 3,
                "guests_count": 2,
                "nightly_price_snapshot_cents": 15000,
                "cleaning_fee_snapshot_cents": 3000,
                "total_price_cents": 48000,
                "cancellation_policy_snapshot": "moderate",
                "status": "cancelled_by_guest",
                "guest_note": null,
                "host_decline_reason": null,
                "cancel_reason": "Flight was rescheduled.",
                "cancel_penalty_type": "late_cancel",
                "cancel_penalty_cents": 24000,
                "expires_at": "2027-07-09T12:00:00.000Z",
                "confirmed_at": "2027-07-01T15:00:00.000Z",
                "cancelled_at": "2027-07-08T10:00:00.000Z",
                "created_at": "2027-07-01T12:00:00.000Z",
                "updated_at": "2027-07-08T10:00:00.000Z",
                "listing": {
                  "id": "22222222-2222-4222-8222-222222222221",
                  "title": "Garden Bungalow",
                  "property_type": "house",
                  "city": "Portland",
                  "neighborhood": "Hawthorne",
                  "cover_photo_url": null
                },
                "guest": {
                  "id": "11111111-1111-4111-8111-111111111111",
                  "full_name": "Alex Guest",
                  "avatar_url": null
                }
              }
            }
            """
        let guestCancelled = try JSONDecoder().decode(
            HostBookingResponse.self,
            from: Data(guestCancelledJSON.utf8)
        ).booking
        #expect(guestCancelled.status == .cancelledByGuest)
        #expect(guestCancelled.cancelReason == "Flight was rescheduled.")
        #expect(guestCancelled.cancelPenaltyType == .lateCancel)
        #expect(guestCancelled.cancelPenaltyCents == 24_000)
        #expect(guestCancelled.cancelledAt == "2027-07-08T10:00:00.000Z")

        let hostCancelledJSON =
            guestCancelledJSON
            .replacingOccurrences(of: "\"cancelled_by_guest\"", with: "\"cancelled_by_host\"")
            .replacingOccurrences(of: "\"late_cancel\"", with: "null")
            .replacingOccurrences(of: "24000", with: "null")
            .replacingOccurrences(
                of: "\"Flight was rescheduled.\"",
                with: "\"Emergency roof repair.\""
            )
        let hostCancelled = try JSONDecoder().decode(
            HostBookingResponse.self,
            from: Data(hostCancelledJSON.utf8)
        ).booking
        #expect(hostCancelled.status == .cancelledByHost)
        #expect(hostCancelled.cancelReason == "Emergency roof repair.")
        #expect(hostCancelled.cancelPenaltyType == nil)
        #expect(hostCancelled.cancelPenaltyCents == nil)
        #expect(hostCancelled.cancelledAt == "2027-07-08T10:00:00.000Z")
    }
}

@Suite("HostBookingRepository and ExploreRepository optional Bearer")
struct HostBookingNetworkingTests {
    @Test(
        "RemoteHostBookingRepository sends Bearer requests for list, detail, confirm, and decline")
    func remoteHostBookingRepositorySendsExpectedRequests() async throws {
        let baseURL = try makeHostTestBaseURL()
        let captured = CapturedHostRequestBox()
        let sampleBooking = makeHostTestBooking(status: .pending)
        let confirmedBooking = makeHostTestBooking(
            status: .confirmed,
            confirmedAt: "2027-07-08T15:00:00.000Z"
        )
        let declinedBooking = makeHostTestBooking(
            status: .declined,
            hostDeclineReason: "Maintenance scheduled."
        )

        let listData = try JSONEncoder().encode(HostBookingsResponse(bookings: [sampleBooking]))
        let detailData = try JSONEncoder().encode(HostBookingResponse(booking: sampleBooking))
        let confirmData = try JSONEncoder().encode(
            ConfirmHostBookingResponse(booking: confirmedBooking, autoDeclinedCount: 1)
        )
        let declineData = try JSONEncoder().encode(HostBookingResponse(booking: declinedBooking))

        let client = APIClient(baseURL: baseURL) { request in
            await captured.append(request)
            let url = try #require(request.url)
            let response = try makeHostTestHTTPResponse(url: url, statusCode: 200)
            if url.path.hasSuffix("/confirm") {
                return (confirmData, response)
            }
            if url.path.hasSuffix("/decline") {
                return (declineData, response)
            }
            if url.path == "/api/v1/host/bookings" {
                return (listData, response)
            }
            return (detailData, response)
        }

        let repo = RemoteHostBookingRepository(
            apiClient: client,
            tokenStore: HostTestTokenStore(token: "host-token-123")
        )

        let listed = try await repo.fetchHostBookings(status: .pending)
        #expect(listed == [sampleBooking])
        let listReq = try #require(await captured.lastRequest)
        #expect(listReq.httpMethod == "GET")
        #expect(listReq.url?.path == "/api/v1/host/bookings")
        #expect(listReq.url?.query == "status=pending")
        #expect(listReq.value(forHTTPHeaderField: "Authorization") == "Bearer host-token-123")
        #expect(listReq.httpShouldHandleCookies == false)

        let detail = try await repo.fetchHostBookingDetail(id: hostTestBookingID1)
        #expect(detail == sampleBooking)

        let confirmResp = try await repo.confirmHostBooking(id: hostTestBookingID1)
        #expect(confirmResp.booking.status == .confirmed)
        #expect(confirmResp.autoDeclinedCount == 1)
        let confirmReq = try #require(await captured.lastRequest)
        #expect(confirmReq.httpMethod == "POST")
        #expect(confirmReq.url?.path == "/api/v1/host/bookings/\(hostTestBookingID1)/confirm")

        let declinedWithReason = try await repo.declineHostBooking(
            id: hostTestBookingID1,
            reason: "  Maintenance scheduled.  "
        )
        #expect(declinedWithReason.status == .declined)
        let declineReq = try #require(await captured.lastRequest)
        #expect(declineReq.httpMethod == "POST")
        #expect(declineReq.url?.path == "/api/v1/host/bookings/\(hostTestBookingID1)/decline")
        let declineBody = try #require(declineReq.httpBody)
        let decodedDecline = try JSONDecoder().decode(
            DeclineHostBookingPayload.self,
            from: declineBody
        )
        #expect(decodedDecline.hostDeclineReason == "Maintenance scheduled.")

        // Blank reason omits the request body so backend accepts empty body cleanly.
        _ = try await repo.declineHostBooking(id: hostTestBookingID1, reason: "   ")
        let emptyDeclineReq = try #require(await captured.lastRequest)
        #expect(emptyDeclineReq.httpBody == nil)
    }

    @Test("APIClient preserves 409 error codes for host confirm and decline")
    func hostBooking409PreservesErrorCodes() async throws {
        let baseURL = try makeHostTestBaseURL()
        let expiredJSON = """
            {
              "error": {
                "code": "BOOKING_EXPIRED",
                "message": "Booking request expired after 24 hours."
              }
            }
            """
        let expiredClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (Data(expiredJSON.utf8), try makeHostTestHTTPResponse(url: url, statusCode: 409))
        }

        do {
            _ = try await expiredClient.confirmHostBooking(
                bearerToken: "host-token",
                id: hostTestBookingID1
            )
            Issue.record("Expected BookingError.conflict")
        } catch let error as BookingError {
            #expect(error.errorCode == "BOOKING_EXPIRED")
            #expect(error.userMessage == "Booking request expired after 24 hours.")
        }

        let conflictJSON = """
            {
              "error": {
                "code": "BOOKING_CONFLICT",
                "message": "Selected nights overlap an already confirmed booking."
              }
            }
            """
        let conflictClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (
                Data(conflictJSON.utf8),
                try makeHostTestHTTPResponse(url: url, statusCode: 409)
            )
        }

        do {
            _ = try await conflictClient.confirmHostBooking(
                bearerToken: "host-token",
                id: hostTestBookingID1
            )
            Issue.record("Expected BookingError.conflict")
        } catch let error as BookingError {
            #expect(error.errorCode == "BOOKING_CONFLICT")
            #expect(error.userMessage == "Selected nights overlap an already confirmed booking.")
        }

        let missingTokenRepo = RemoteHostBookingRepository(
            apiClient: conflictClient,
            tokenStore: HostTestTokenStore(token: nil)
        )
        await #expect(throws: BookingError.unauthorized) {
            _ = try await missingTokenRepo.fetchHostBookings()
        }

        let noCallClient = APIClient(baseURL: baseURL) { _ in
            Issue.record("Network should not be called for unsafe host booking ID")
            throw URLError(.badURL)
        }
        await #expect(throws: BookingError.invalidResponse) {
            _ = try await noCallClient.confirmHostBooking(
                bearerToken: "host-token",
                id: "../bookings"
            )
        }
        await #expect(throws: BookingError.invalidResponse) {
            _ = try await noCallClient.declineHostBooking(
                bearerToken: "host-token",
                id: "bad/id"
            )
        }
        await #expect(throws: BookingError.invalidResponse) {
            _ = try await noCallClient.cancelHostBooking(
                bearerToken: "host-token",
                id: "../cancel",
                payload: HostCancelBookingPayload(cancelReason: "Repair")
            )
        }
    }

    @Test(
        "APIClient.fetchHostBookings supports group query and RemoteHostBookingRepository cancels confirmed bookings"
    )
    func hostBookingsGroupQueryAndCancelBooking() async throws {
        let baseURL = try makeHostTestBaseURL()
        let captured = CapturedHostRequestBox()
        let cancelled = HostBookingDetail(
            id: hostTestBookingID1,
            listingID: hostTestListingID1,
            guestID: hostTestGuestID,
            checkIn: "2027-07-10",
            checkOut: "2027-07-12",
            nights: 2,
            guestsCount: 2,
            nightlyPriceSnapshotCents: 15_000,
            cleaningFeeSnapshotCents: 3_000,
            totalPriceCents: 33_000,
            cancellationPolicySnapshot: .flexible,
            status: .cancelledByHost,
            guestNote: "Looking forward to staying!",
            hostDeclineReason: nil,
            cancelReason: "Emergency water pipe repair.",
            cancelPenaltyType: nil,
            cancelPenaltyCents: nil,
            expiresAt: "2027-07-09T12:00:00.000Z",
            confirmedAt: "2027-07-08T15:00:00.000Z",
            cancelledAt: "2027-07-09T08:00:00.000Z",
            createdAt: "2027-07-08T12:00:00.000Z",
            updatedAt: "2027-07-09T08:00:00.000Z",
            listing: BookingListingSummary(
                id: hostTestListingID1,
                title: "Garden Bungalow",
                propertyType: .house,
                city: "Portland",
                neighborhood: "Hawthorne",
                coverPhotoURL: "/uploads/listings/bungalow.jpg"
            ),
            guest: PublicListingHost(
                id: hostTestGuestID,
                fullName: "Alex Guest",
                avatarURL: "/uploads/avatars/alex.jpg"
            )
        )
        let listData = try JSONEncoder().encode(HostBookingsResponse(bookings: [cancelled]))
        let cancelData = try JSONEncoder().encode(HostBookingResponse(booking: cancelled))

        let client = APIClient(baseURL: baseURL) { request in
            await captured.append(request)
            let url = try #require(request.url)
            let response = try makeHostTestHTTPResponse(url: url, statusCode: 200)
            if url.path.hasSuffix("/cancel") {
                return (cancelData, response)
            }
            return (listData, response)
        }

        let grouped = try await client.fetchHostBookings(
            bearerToken: "host-token-123",
            group: .cancelled
        )
        #expect(grouped.bookings == [cancelled])
        let groupReq = try #require(await captured.lastRequest)
        #expect(groupReq.httpMethod == "GET")
        #expect(groupReq.url?.path == "/api/v1/host/bookings")
        #expect(groupReq.url?.query == "group=cancelled")

        let repo = RemoteHostBookingRepository(
            apiClient: client,
            tokenStore: HostTestTokenStore(token: "host-token-123")
        )
        let result = try await repo.cancelHostBooking(
            id: hostTestBookingID1,
            reason: "  Emergency water pipe repair.  "
        )
        #expect(result.status == .cancelledByHost)
        #expect(result.cancelReason == "Emergency water pipe repair.")
        #expect(result.cancelPenaltyType == nil)
        #expect(result.cancelPenaltyCents == nil)

        let cancelReq = try #require(await captured.lastRequest)
        #expect(cancelReq.httpMethod == "POST")
        #expect(cancelReq.url?.path == "/api/v1/host/bookings/\(hostTestBookingID1)/cancel")
        #expect(cancelReq.value(forHTTPHeaderField: "Authorization") == "Bearer host-token-123")
        #expect(cancelReq.httpShouldHandleCookies == false)
        let body = try #require(cancelReq.httpBody)
        let payload = try JSONDecoder().decode(HostCancelBookingPayload.self, from: body)
        #expect(payload.cancelReason == "Emergency water pipe repair.")
    }

    @Test("cancelHostBooking maps 400 validation, 409 invalid state, 401 unauthorized, and offline")
    func cancelHostBookingErrorMapping() async throws {
        let baseURL = try makeHostTestBaseURL()
        let validationJSON = """
            {
              "error": {
                "code": "VALIDATION_ERROR",
                "message": "Please provide a reason for cancelling this confirmed booking.",
                "details": {
                  "issues": [
                    { "path": "cancel_reason", "message": "Cancellation reason is required." }
                  ]
                }
              }
            }
            """
        let validationClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (
                Data(validationJSON.utf8),
                try makeHostTestHTTPResponse(url: url, statusCode: 400)
            )
        }

        do {
            _ = try await validationClient.cancelHostBooking(
                bearerToken: "host-token",
                id: hostTestBookingID1,
                payload: HostCancelBookingPayload(cancelReason: "")
            )
            Issue.record("Expected BookingError.serverError")
        } catch let error as BookingError {
            #expect(error.statusCode == 400)
            #expect(error.errorCode == "VALIDATION_ERROR")
            #expect(error.fieldErrors["cancel_reason"] == "Cancellation reason is required.")
        }

        let invalidStateJSON = """
            {
              "error": {
                "code": "BOOKING_INVALID_STATE",
                "message": "Only confirmed bookings can be cancelled by the host.",
                "details": { "status": "pending" }
              }
            }
            """
        let invalidStateClient = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            return (
                Data(invalidStateJSON.utf8),
                try makeHostTestHTTPResponse(url: url, statusCode: 409)
            )
        }

        do {
            _ = try await invalidStateClient.cancelHostBooking(
                bearerToken: "host-token",
                id: hostTestBookingID1,
                payload: HostCancelBookingPayload(cancelReason: "Schedule conflict")
            )
            Issue.record("Expected BookingError.conflict")
        } catch let error as BookingError {
            #expect(error.statusCode == 409)
            #expect(error.errorCode == "BOOKING_INVALID_STATE")
            #expect(error.userMessage == "Only confirmed bookings can be cancelled by the host.")
        }

        let missingTokenRepo = RemoteHostBookingRepository(
            apiClient: invalidStateClient,
            tokenStore: HostTestTokenStore(token: nil)
        )
        await #expect(throws: BookingError.unauthorized) {
            _ = try await missingTokenRepo.cancelHostBooking(
                id: hostTestBookingID1,
                reason: "Schedule conflict"
            )
        }

        let offlineClient = APIClient(baseURL: baseURL) { _ in
            throw URLError(.cannotConnectToHost)
        }
        await #expect(throws: BookingError.networkUnavailable) {
            _ = try await offlineClient.cancelHostBooking(
                bearerToken: "host-token",
                id: hostTestBookingID1,
                payload: HostCancelBookingPayload(cancelReason: "Schedule conflict")
            )
        }
    }

    @Test(
        "RemoteExploreRepository attaches Bearer token when tokenStore has a token and omits it otherwise"
    )
    func remoteExploreRepositoryOptionalBearer() async throws {
        let baseURL = try makeHostTestBaseURL()
        let captured = CapturedHostRequestBox()
        let responseJSON = """
            {
              "listing": {
                "id": "22222222-2222-4222-8222-222222222221",
                "host_id": "33333333-3333-4333-8333-333333333333",
                "title": "Garden Bungalow",
                "description": "Cozy bungalow.",
                "property_type": "house",
                "city": "Portland",
                "neighborhood": "Hawthorne",
                "house_rules": null,
                "max_guests": 4,
                "bedrooms": 2,
                "beds": 2,
                "bathrooms": 1.0,
                "amenities": ["wifi"],
                "nightly_price_cents": 15000,
                "cleaning_fee_cents": 3000,
                "min_nights": 1,
                "cancellation_policy": "flexible",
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
                "full_address": "101 SE Hawthorne Blvd",
                "check_in_instructions": "Lockbox code 7711."
              },
              "calendar": {
                "month": "2027-07",
                "unavailable_dates": []
              }
            }
            """

        let client = APIClient(baseURL: baseURL) { request in
            await captured.append(request)
            let url = try #require(request.url)
            let response = try makeHostTestHTTPResponse(url: url, statusCode: 200)
            return (Data(responseJSON.utf8), response)
        }

        let authedRepo = RemoteExploreRepository(
            apiClient: client,
            tokenStore: HostTestTokenStore(token: "  guest-bearer-token  ")
        )
        let authedDetail = try await authedRepo.fetchListingDetail(
            id: hostTestListingID1,
            month: "2027-07"
        )
        #expect(authedDetail.listing.fullAddress == "101 SE Hawthorne Blvd")
        #expect(authedDetail.listing.checkInInstructions == "Lockbox code 7711.")
        let authedReq = try #require(await captured.lastRequest)
        #expect(authedReq.value(forHTTPHeaderField: "Authorization") == "Bearer guest-bearer-token")

        let anonymousRepo = RemoteExploreRepository(apiClient: client)
        _ = try await anonymousRepo.fetchListingDetail(id: hostTestListingID1, month: nil)
        let anonReq = try #require(await captured.lastRequest)
        #expect(anonReq.value(forHTTPHeaderField: "Authorization") == nil)
    }
}

@Suite("HostBookingsViewModel")
@MainActor
struct HostBookingsViewModelTests {
    @Test(
        "Loads bookings, filters by All/Pending/Upcoming/Completed/Cancelled, and detects overlapping pending requests"
    )
    func loadsFiltersAndComputesCounts() async throws {
        let repo = FakeHostBookingRepository(baseURL: try makeHostTestBaseURL())
        let pendingA = makeHostTestBooking(
            id: hostTestBookingID1,
            status: .pending,
            checkIn: "2027-07-10",
            checkOut: "2027-07-12"
        )
        let pendingB = makeHostTestBooking(
            id: hostTestBookingID2,
            status: .pending,
            checkIn: "2027-07-11",
            checkOut: "2027-07-13"
        )
        let confirmed = makeHostTestBooking(
            id: hostTestBookingID3,
            status: .confirmed,
            checkIn: "2027-07-20",
            checkOut: "2027-07-22"
        )
        let completed = makeHostTestBooking(
            id: "44444444-4444-4444-8444-444444444445",
            status: .completed,
            checkIn: "2027-06-01",
            checkOut: "2027-06-03"
        )
        let expired = makeHostTestBooking(
            id: hostTestBookingID4,
            status: .expired,
            checkIn: "2027-07-01",
            checkOut: "2027-07-03"
        )
        let guestCancelled = makeHostTestBooking(
            id: "44444444-4444-4444-8444-444444444446",
            status: .cancelledByGuest,
            checkIn: "2027-07-04",
            checkOut: "2027-07-06"
        )
        let hostCancelled = makeHostTestBooking(
            id: "44444444-4444-4444-8444-444444444447",
            status: .cancelledByHost,
            checkIn: "2027-07-06",
            checkOut: "2027-07-08"
        )
        let declined = makeHostTestBooking(
            id: "44444444-4444-4444-8444-444444444448",
            status: .declined,
            checkIn: "2027-07-08",
            checkOut: "2027-07-09"
        )
        await repo.enqueueList(
            .success([
                pendingA, pendingB, confirmed, completed, expired, guestCancelled, hostCancelled,
                declined,
            ])
        )

        #expect(
            HostBookingsFilter.allCases.map(\.displayLabel) == [
                "All", "Pending", "Upcoming", "Completed", "Cancelled",
            ]
        )

        let viewModel = HostBookingsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.isLoading == false)
        #expect(viewModel.bookings.count == 8)
        #expect(viewModel.pendingCount == 2)
        #expect(viewModel.upcomingCount == 1)
        #expect(viewModel.completedCount == 1)
        #expect(viewModel.cancelledCount == 4)
        #expect(viewModel.overlappingPendingIDs == Set([hostTestBookingID1, hostTestBookingID2]))

        viewModel.selectedFilter = .pending
        #expect(viewModel.filteredBookings.map(\.id) == [hostTestBookingID1, hostTestBookingID2])

        viewModel.selectedFilter = .upcoming
        #expect(viewModel.filteredBookings.map(\.id) == [hostTestBookingID3])

        viewModel.selectedFilter = .completed
        #expect(viewModel.filteredBookings.map(\.id) == ["44444444-4444-4444-8444-444444444445"])

        viewModel.selectedFilter = .cancelled
        #expect(
            viewModel.filteredBookings.map(\.id) == [
                hostTestBookingID4,
                "44444444-4444-4444-8444-444444444446",
                "44444444-4444-4444-8444-444444444447",
                "44444444-4444-4444-8444-444444444448",
            ]
        )

        // Subsequent initial load is skipped once loaded.
        await viewModel.loadInitialIfNeeded()
        #expect(await repo.listCalls.count == 1)
    }

    @Test("Confirms booking, reports auto-declined count in infoMessage, and refreshes list")
    func confirmBookingReportsAutoDeclinedAndRefreshes() async throws {
        let repo = FakeHostBookingRepository(baseURL: try makeHostTestBaseURL())
        let pendingA = makeHostTestBooking(
            id: hostTestBookingID1,
            status: .pending,
            checkIn: "2027-07-10",
            checkOut: "2027-07-12"
        )
        let pendingB = makeHostTestBooking(
            id: hostTestBookingID2,
            status: .pending,
            checkIn: "2027-07-11",
            checkOut: "2027-07-13"
        )
        let confirmedA = makeHostTestBooking(
            id: hostTestBookingID1,
            status: .confirmed,
            checkIn: "2027-07-10",
            checkOut: "2027-07-12",
            confirmedAt: "2027-07-08T15:00:00.000Z"
        )
        let autoDeclinedB = makeHostTestBooking(
            id: hostTestBookingID2,
            status: .declined,
            checkIn: "2027-07-11",
            checkOut: "2027-07-13",
            hostDeclineReason:
                "Dates are no longer available because another booking was confirmed."
        )

        await repo.enqueueList(.success([pendingA, pendingB]))
        await repo.enqueueConfirm(
            .success(ConfirmHostBookingResponse(booking: confirmedA, autoDeclinedCount: 1))
        )
        await repo.enqueueList(.success([confirmedA, autoDeclinedB]))

        let viewModel = HostBookingsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()
        await viewModel.confirmBooking(id: hostTestBookingID1)

        #expect(viewModel.processingBookingID == nil)
        #expect(viewModel.bannerError == nil)
        #expect(
            viewModel.infoMessage
                == "Booking confirmed. 1 overlapping pending request was automatically declined."
        )
        #expect(viewModel.upcomingCount == 1)
        #expect(viewModel.pendingCount == 0)
        #expect(viewModel.completedCount == 0)
        #expect(viewModel.cancelledCount == 1)
        #expect(await repo.confirmCalls == [hostTestBookingID1])
        #expect(await repo.listCalls.count == 2)
    }

    @Test(
        "Handles 409 BOOKING_CONFLICT and 409 BOOKING_EXPIRED with clear bannerError and auto-refresh"
    )
    func handlesConflictAndExpiredByAutoRefreshing() async throws {
        let repo = FakeHostBookingRepository(baseURL: try makeHostTestBaseURL())
        let pending = makeHostTestBooking(id: hostTestBookingID1, status: .pending)
        let expiredServer = makeHostTestBooking(id: hostTestBookingID1, status: .expired)
        let declinedServer = makeHostTestBooking(id: hostTestBookingID1, status: .declined)

        await repo.enqueueList(.success([pending]))
        await repo.enqueueConfirm(
            .failure(
                BookingError.conflict(
                    message: "Selected nights conflict with an already confirmed booking.",
                    code: "BOOKING_CONFLICT"
                )
            )
        )
        await repo.enqueueList(.success([declinedServer]))
        await repo.enqueueConfirm(
            .failure(
                BookingError.conflict(
                    message: "This booking request expired after 24 hours.",
                    code: "BOOKING_EXPIRED"
                )
            )
        )
        await repo.enqueueList(.success([expiredServer]))

        let viewModel = HostBookingsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        await viewModel.confirmBooking(id: hostTestBookingID1)
        #expect(
            viewModel.bannerError
                == "Selected nights conflict with an already confirmed booking."
        )
        #expect(viewModel.canRetry == false)
        #expect(viewModel.bookings.first?.status == .declined)

        await viewModel.confirmBooking(id: hostTestBookingID1)
        #expect(viewModel.bannerError == "This booking request expired after 24 hours.")
        #expect(viewModel.canRetry == false)
        #expect(viewModel.bookings.first?.status == .expired)
        #expect(await repo.listCalls.count == 3)
    }

    @Test("Validates decline reason length and NUL bytes, then submits valid trimmed reason")
    func declineValidationAndSubmission() async throws {
        let repo = FakeHostBookingRepository(baseURL: try makeHostTestBaseURL())
        let pending = makeHostTestBooking(id: hostTestBookingID1, status: .pending)
        let declined = makeHostTestBooking(
            id: hostTestBookingID1,
            status: .declined,
            hostDeclineReason: "Property undergoing repairs."
        )
        await repo.enqueueList(.success([pending]))
        await repo.enqueueDecline(.success(declined))
        await repo.enqueueList(.success([declined]))

        let viewModel = HostBookingsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        viewModel.beginDecline(bookingID: hostTestBookingID1)
        #expect(viewModel.decliningBookingID == hostTestBookingID1)

        viewModel.declineReasonInput = String(repeating: "x", count: 501)
        await viewModel.submitDecline()
        #expect(
            viewModel.declineValidationError == "Decline reason must be 500 characters or fewer."
        )
        #expect(await repo.declineCalls.isEmpty)

        viewModel.declineReasonInput = "Bad\0reason"
        await viewModel.submitDecline()
        #expect(
            viewModel.declineValidationError == "Decline reason contains unsupported characters."
        )
        #expect(await repo.declineCalls.isEmpty)

        viewModel.declineReasonInput = "  Property undergoing repairs.  "
        await viewModel.submitDecline()

        #expect(viewModel.decliningBookingID == nil)
        #expect(viewModel.declineReasonInput.isEmpty)
        #expect(viewModel.declineValidationError == nil)
        #expect(viewModel.infoMessage == "Booking request declined.")
        #expect(viewModel.bookings.first?.status == .declined)

        let declineCalls = await repo.declineCalls
        #expect(declineCalls.count == 1)
        #expect(declineCalls[0].id == hostTestBookingID1)
        #expect(declineCalls[0].reason == "Property undergoing repairs.")

        viewModel.beginDecline(bookingID: hostTestBookingID1)
        viewModel.declineReasonInput = "Draft"
        viewModel.cancelDecline()
        #expect(viewModel.decliningBookingID == nil)
        #expect(viewModel.declineReasonInput.isEmpty)
    }

    @Test("Enables Retry on network errors for load and confirm, and ignores CancellationError")
    func retriesNetworkFailuresAndIgnoresCancellation() async throws {
        let repo = FakeHostBookingRepository(baseURL: try makeHostTestBaseURL())
        let pending = makeHostTestBooking(id: hostTestBookingID1, status: .pending)
        let confirmed = makeHostTestBooking(id: hostTestBookingID1, status: .confirmed)

        await repo.enqueueList(.failure(BookingError.networkUnavailable))
        await repo.enqueueList(.success([pending]))
        await repo.enqueueConfirm(.failure(BookingError.networkUnavailable))
        await repo.enqueueConfirm(
            .success(ConfirmHostBookingResponse(booking: confirmed, autoDeclinedCount: 0))
        )
        await repo.enqueueList(.success([confirmed]))
        await repo.enqueueList(.failure(CancellationError()))

        let viewModel = HostBookingsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)

        await viewModel.retryLastAction()
        #expect(viewModel.bookings == [pending])
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.canRetry == false)

        await viewModel.confirmBooking(id: hostTestBookingID1)
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)

        await viewModel.retryLastAction()
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
        #expect(
            viewModel.infoMessage
                == "Booking confirmed. The guest can now view the address and check-in instructions."
        )
        #expect(viewModel.bookings.first?.status == .confirmed)

        await viewModel.refresh()
        #expect(viewModel.bannerError == nil)

        viewModel.clearFeedback()
        #expect(viewModel.infoMessage == nil)
    }

    @Test(
        "Cancelling decline clears stale decline retry state and ignores duplicate in-flight confirms"
    )
    func cancelDeclineClearsRetryAndIgnoresDuplicateConfirm() async throws {
        let repo = FakeHostBookingRepository(baseURL: try makeHostTestBaseURL())
        let pending = makeHostTestBooking(id: hostTestBookingID1, status: .pending)
        let confirmed = makeHostTestBooking(id: hostTestBookingID1, status: .confirmed)
        await repo.enqueueList(.success([pending]))
        await repo.enqueueDecline(.failure(BookingError.networkUnavailable))
        await repo.enqueueList(.success([confirmed]))
        await repo.setConfirmHandler { _ in
            try await Task.sleep(for: .milliseconds(30))
            return ConfirmHostBookingResponse(booking: confirmed, autoDeclinedCount: 0)
        }

        let viewModel = HostBookingsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        viewModel.beginDecline(bookingID: hostTestBookingID1)
        viewModel.declineReasonInput = "Temporarily unavailable"
        await viewModel.submitDecline()
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)

        viewModel.cancelDecline()
        #expect(viewModel.decliningBookingID == nil)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.canRetry == false)

        async let firstConfirm: Void = viewModel.confirmBooking(id: hostTestBookingID1)
        await Task.yield()
        await viewModel.confirmBooking(id: hostTestBookingID2)
        await firstConfirm

        #expect(await repo.confirmCalls == [hostTestBookingID1])
        #expect(viewModel.isLoading == false)
        #expect(viewModel.processingBookingID == nil)
    }

    @Test(
        "Host cancel requires non-empty valid reason, closes decline composer, and submits trimmed reason"
    )
    func hostCancelValidationMutualExclusionAndSubmission() async throws {
        let repo = FakeHostBookingRepository(baseURL: try makeHostTestBaseURL())
        let pending = makeHostTestBooking(id: hostTestBookingID1, status: .pending)
        let confirmed = makeHostTestBooking(
            id: hostTestBookingID2,
            status: .confirmed,
            confirmedAt: "2027-07-08T15:00:00.000Z"
        )
        let hostCancelled = HostBookingDetail(
            id: hostTestBookingID2,
            listingID: hostTestListingID1,
            guestID: hostTestGuestID,
            checkIn: "2027-07-10",
            checkOut: "2027-07-12",
            nights: 2,
            guestsCount: 2,
            nightlyPriceSnapshotCents: 15_000,
            cleaningFeeSnapshotCents: 3_000,
            totalPriceCents: 33_000,
            cancellationPolicySnapshot: .flexible,
            status: .cancelledByHost,
            guestNote: "Looking forward to staying!",
            cancelReason: "Emergency plumbing work.",
            expiresAt: "2027-07-09T12:00:00.000Z",
            confirmedAt: "2027-07-08T15:00:00.000Z",
            cancelledAt: "2027-07-09T08:00:00.000Z",
            createdAt: "2027-07-08T12:00:00.000Z",
            updatedAt: "2027-07-09T08:00:00.000Z",
            listing: confirmed.listing,
            guest: confirmed.guest
        )

        await repo.enqueueList(.success([pending, confirmed]))
        await repo.enqueueCancel(.success(hostCancelled))
        await repo.enqueueList(.success([pending, hostCancelled]))

        let viewModel = HostBookingsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        // Opening cancel closes an open decline composer.
        viewModel.beginDecline(bookingID: hostTestBookingID1)
        viewModel.declineReasonInput = "Draft decline"
        viewModel.beginCancel(bookingID: hostTestBookingID2)
        #expect(viewModel.decliningBookingID == nil)
        #expect(viewModel.declineReasonInput.isEmpty)
        #expect(viewModel.cancellingBookingID == hostTestBookingID2)

        // Blank or whitespace-only reason is rejected without calling repository.
        viewModel.cancelReasonInput = "   "
        await viewModel.submitCancel()
        #expect(
            viewModel.cancelValidationError
                == "Please provide a reason for cancelling this confirmed booking."
        )
        #expect(await repo.cancelCalls.isEmpty)

        // NUL byte and > 500 characters are rejected locally.
        viewModel.cancelReasonInput = "Bad\0reason"
        await viewModel.submitCancel()
        #expect(
            viewModel.cancelValidationError
                == "Cancellation reason contains unsupported characters."
        )
        #expect(await repo.cancelCalls.isEmpty)

        viewModel.cancelReasonInput = String(repeating: "z", count: 501)
        await viewModel.submitCancel()
        #expect(
            viewModel.cancelValidationError
                == "Cancellation reason must be 500 characters or fewer."
        )
        #expect(await repo.cancelCalls.isEmpty)

        // Valid trimmed reason succeeds, clears composer, updates counts, and refreshes list.
        viewModel.cancelReasonInput = "  Emergency plumbing work.  "
        await viewModel.submitCancel()

        #expect(viewModel.cancellingBookingID == nil)
        #expect(viewModel.cancelReasonInput.isEmpty)
        #expect(viewModel.cancelValidationError == nil)
        #expect(viewModel.bannerError == nil)
        #expect(
            viewModel.infoMessage
                == "Booking cancelled. Those dates are now open on your calendar."
        )
        #expect(viewModel.upcomingCount == 0)
        #expect(viewModel.cancelledCount == 1)

        let cancelCalls = await repo.cancelCalls
        #expect(cancelCalls.count == 1)
        #expect(cancelCalls[0].id == hostTestBookingID2)
        #expect(cancelCalls[0].reason == "Emergency plumbing work.")
        #expect(await repo.listCalls.count == 2)
    }

    @Test("Host cancel maps 400 field error, 409 conflict auto-refresh, and network Retry")
    func hostCancelErrorHandlingAndRetry() async throws {
        let repo = FakeHostBookingRepository(baseURL: try makeHostTestBaseURL())
        let confirmed = makeHostTestBooking(
            id: hostTestBookingID2,
            status: .confirmed,
            confirmedAt: "2027-07-08T15:00:00.000Z"
        )
        let alreadyCompleted = makeHostTestBooking(
            id: hostTestBookingID2,
            status: .completed,
            confirmedAt: "2027-07-08T15:00:00.000Z"
        )
        let cancelled = makeHostTestBooking(
            id: hostTestBookingID2,
            status: .cancelledByHost,
            confirmedAt: "2027-07-08T15:00:00.000Z"
        )

        await repo.enqueueList(.success([confirmed]))
        await repo.enqueueCancel(
            .failure(
                BookingError.serverError(
                    statusCode: 400,
                    code: "VALIDATION_ERROR",
                    message: "Validation failed.",
                    fieldErrors: ["cancel_reason": "Cancellation reason is required."]
                )
            )
        )
        await repo.enqueueCancel(.failure(BookingError.networkUnavailable))
        await repo.enqueueCancel(.success(cancelled))
        await repo.enqueueList(.success([cancelled]))
        await repo.enqueueCancel(
            .failure(
                BookingError.conflict(
                    message: "Completed bookings cannot be cancelled.",
                    code: "BOOKING_INVALID_STATE"
                )
            )
        )
        await repo.enqueueList(.success([alreadyCompleted]))

        let viewModel = HostBookingsViewModel(repository: repo)
        await viewModel.loadInitialIfNeeded()

        // 400 validation error maps cancel_reason directly to cancelValidationError.
        viewModel.beginCancel(bookingID: hostTestBookingID2)
        viewModel.cancelReasonInput = "Repair scheduled"
        await viewModel.submitCancel()
        #expect(viewModel.cancelValidationError == "Cancellation reason is required.")
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.canRetry == false)
        #expect(viewModel.cancellingBookingID == hostTestBookingID2)

        // Network failure enables Retry and preserves reason.
        await viewModel.submitCancel()
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)

        await viewModel.retryLastAction()
        #expect(viewModel.cancellingBookingID == nil)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.bookings.first?.status == .cancelledByHost)

        // 409 invalid state closes cancel composer, auto-refreshes list, and keeps banner error.
        viewModel.beginCancel(bookingID: hostTestBookingID2)
        viewModel.cancelReasonInput = "Too late"
        await viewModel.submitCancel()
        #expect(viewModel.cancellingBookingID == nil)
        #expect(viewModel.bannerError == "Completed bookings cannot be cancelled.")
        #expect(viewModel.canRetry == false)
        #expect(viewModel.bookings.first?.status == .completed)

        // Cancelling the cancel composer clears any stale cancel retry state.
        await repo.enqueueCancel(.failure(BookingError.networkUnavailable))
        viewModel.beginCancel(bookingID: hostTestBookingID2)
        viewModel.cancelReasonInput = "Draft reason"
        await viewModel.submitCancel()
        #expect(viewModel.canRetry == true)
        viewModel.cancelCancellation()
        #expect(viewModel.cancellingBookingID == nil)
        #expect(viewModel.cancelReasonInput.isEmpty)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.canRetry == false)
    }
}
