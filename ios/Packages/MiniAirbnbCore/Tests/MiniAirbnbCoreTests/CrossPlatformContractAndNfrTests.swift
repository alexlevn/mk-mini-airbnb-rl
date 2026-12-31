import Foundation
import MiniAirbnbCore
import Testing

// MARK: - Seeded Fixture Constants

private let contractHostID = "10000000-0000-4000-8000-000000000001"
private let contractGuestID = "10000000-0000-4000-8000-000000000003"
private let contractListingID = "20000000-0000-4000-8000-000000000001"
private let contractPhotoID = "30000000-0000-4000-8000-000000000001"
private let contractBookingID = "40000000-0000-4000-8000-000000000001"
private let contractConversationID = "50000000-0000-4000-8000-000000000001"
private let contractMessageID = "60000000-0000-4000-8000-000000000001"
private let contractNotificationID = "70000000-0000-4000-8000-000000000001"
private let contractReviewID = "80000000-0000-4000-8000-000000000001"

private func makeLocalBaseURL() throws -> URL {
    try #require(URL(string: "http://127.0.0.1:23313"))
}

private func decodeFixture<T: Decodable>(_ type: T.Type, json: String) throws -> T {
    let data = Data(json.utf8)
    return try JSONDecoder().decode(type, from: data)
}

private func makeSeededListingPhoto() -> ListingPhoto {
    ListingPhoto(
        id: contractPhotoID,
        listingID: contractListingID,
        url: "/uploads/listings/seed-austin-loft-1.png",
        sortOrder: 0,
        createdAt: "2027-04-01T10:00:00.000Z"
    )
}

private func makeSeededPublicListingSummary(isFavorited: Bool = true) -> PublicListingSummary {
    PublicListingSummary(
        id: contractListingID,
        hostID: contractHostID,
        title: "Sunlit East Austin Loft",
        description: "Open-plan loft near coffee roasters and local trails.",
        propertyType: .apartment,
        city: "Austin",
        neighborhood: "East Cesar Chavez",
        houseRules: "Quiet hours after 10 PM.",
        maxGuests: 4,
        bedrooms: 2,
        beds: 2,
        bathrooms: 1.5,
        amenities: [.wifi, .kitchen, .workspace, .selfCheckin],
        nightlyPriceCents: 14_500,
        cleaningFeeCents: 3_500,
        minNights: 2,
        cancellationPolicy: .moderate,
        status: .published,
        avgRating: 4.85,
        reviewCount: 2,
        photos: [makeSeededListingPhoto()],
        createdAt: "2027-04-01T10:00:00.000Z",
        updatedAt: "2027-04-02T10:00:00.000Z",
        isFavorited: isFavorited
    )
}

private func makeSeededBookingListingSummary() -> BookingListingSummary {
    BookingListingSummary(
        id: contractListingID,
        title: "Sunlit East Austin Loft",
        propertyType: .apartment,
        city: "Austin",
        neighborhood: "East Cesar Chavez",
        coverPhotoURL: "/uploads/listings/seed-austin-loft-1.png"
    )
}

private func makeSeededGuestBookingSummary() -> GuestBookingSummary {
    GuestBookingSummary(
        id: contractBookingID,
        listingID: contractListingID,
        guestID: contractGuestID,
        checkIn: "2027-05-10",
        checkOut: "2027-05-12",
        nights: 2,
        guestsCount: 2,
        nightlyPriceSnapshotCents: 14_500,
        cleaningFeeSnapshotCents: 3_500,
        totalPriceCents: 32_500,
        cancellationPolicySnapshot: .moderate,
        status: .confirmed,
        expiresAt: "2027-05-02T12:00:00.000Z",
        createdAt: "2027-05-01T12:00:00.000Z",
        listing: makeSeededBookingListingSummary(),
        host: PublicListingHost(
            id: contractHostID,
            fullName: "Elena Vance",
            avatarURL: "/uploads/avatars/seed-host-elena.png"
        ),
        hasReview: false
    )
}

private func makeSeededConversationSummary() -> ConversationSummary {
    ConversationSummary(
        id: contractConversationID,
        listingID: contractListingID,
        bookingID: contractBookingID,
        guestID: contractGuestID,
        hostID: contractHostID,
        viewerRole: .guest,
        listing: makeSeededBookingListingSummary(),
        booking: ConversationBookingSummary(
            id: contractBookingID,
            checkIn: "2027-05-10",
            checkOut: "2027-05-12",
            status: .confirmed
        ),
        counterpart: ConversationParticipant(
            id: contractHostID,
            fullName: "Elena Vance",
            avatarURL: "/uploads/avatars/seed-host-elena.png"
        ),
        lastMessage: ConversationLastMessage(
            id: contractMessageID,
            senderID: contractHostID,
            body: "Welcome! Check-in instructions are ready in your trip details.",
            createdAt: "2027-05-02T14:00:00.000Z"
        ),
        unreadCount: 1,
        lastMessageAt: "2027-05-02T14:00:00.000Z",
        createdAt: "2027-05-01T12:30:00.000Z"
    )
}

private func makeSeededFavoriteItem() -> FavoriteItem {
    FavoriteItem(
        listing: makeSeededPublicListingSummary(isFavorited: true),
        favoritedAt: "2027-05-01T15:00:00.000Z"
    )
}

// MARK: - Fake Repositories for Offline + Retry Recovery

private actor FakeRetryExploreRepository: ExploreRepository {
    let apiBaseURL: URL
    private let apiClient: APIClient
    private var shouldFailNext = true
    private(set) var searchCallCount = 0
    private let listingsToReturn: [PublicListingSummary]

    init(baseURL: URL, listings: [PublicListingSummary]) {
        self.apiBaseURL = baseURL
        self.apiClient = APIClient(baseURL: baseURL)
        self.listingsToReturn = listings
    }

    nonisolated func resolveMediaURL(path: String?) -> URL? {
        guard let path else {
            return nil
        }
        return apiClient.resolveMediaURL(path: path)
    }

    func setShouldFailNext(_ shouldFail: Bool) {
        shouldFailNext = shouldFail
    }

    func searchListings(query: ListingSearchQuery) async throws -> [PublicListingSummary] {
        searchCallCount += 1
        if shouldFailNext {
            throw ExploreError.networkUnavailable
        }
        return listingsToReturn
    }

    func fetchListingDetail(
        id: String,
        month: String?
    ) async throws -> PublicListingDetailResponse {
        throw ExploreError.networkUnavailable
    }

    func fetchListingQuote(
        listingID: String,
        checkIn: String,
        checkOut: String,
        guests: Int
    ) async throws -> ListingQuote {
        throw ExploreError.networkUnavailable
    }
}

private actor FakeRetryBookingRepository: BookingRepository {
    let apiBaseURL: URL
    private let apiClient: APIClient
    private var shouldFailNext = true
    private(set) var fetchTripsCallCount = 0
    private let tripsToReturn: [GuestBookingSummary]

    init(baseURL: URL, trips: [GuestBookingSummary]) {
        self.apiBaseURL = baseURL
        self.apiClient = APIClient(baseURL: baseURL)
        self.tripsToReturn = trips
    }

    nonisolated func resolveMediaURL(path: String?) -> URL? {
        guard let path else {
            return nil
        }
        return apiClient.resolveMediaURL(path: path)
    }

    func setShouldFailNext(_ shouldFail: Bool) {
        shouldFailNext = shouldFail
    }

    func createBookingRequest(_ payload: CreateBookingPayload) async throws -> GuestBookingDetail {
        throw BookingError.networkUnavailable
    }

    func fetchGuestTrips() async throws -> [GuestBookingSummary] {
        fetchTripsCallCount += 1
        if shouldFailNext {
            throw BookingError.networkUnavailable
        }
        return tripsToReturn
    }

    func fetchGuestBookingDetail(id: String) async throws -> GuestBookingDetail {
        throw BookingError.networkUnavailable
    }

    func fetchGuestBookingCancelPreview(id: String) async throws -> CancelBookingPreview {
        throw BookingError.networkUnavailable
    }

    func cancelGuestBooking(id: String, reason: String?) async throws -> GuestBookingDetail {
        throw BookingError.networkUnavailable
    }
}

private actor FakeRetryConversationRepository: ConversationRepository {
    let apiBaseURL: URL
    private let apiClient: APIClient
    private var shouldFailNext = true
    private(set) var fetchConversationsCallCount = 0
    private let conversationsToReturn: [ConversationSummary]

    init(baseURL: URL, conversations: [ConversationSummary]) {
        self.apiBaseURL = baseURL
        self.apiClient = APIClient(baseURL: baseURL)
        self.conversationsToReturn = conversations
    }

    nonisolated func resolveMediaURL(path: String?) -> URL? {
        guard let path else {
            return nil
        }
        return apiClient.resolveMediaURL(path: path)
    }

    func setShouldFailNext(_ shouldFail: Bool) {
        shouldFailNext = shouldFail
    }

    func createOrOpenConversation(
        listingID: String?,
        bookingID: String?
    ) async throws -> ConversationSummary {
        throw ConversationError.network(ConversationError.defaultNetworkMessage)
    }

    func fetchConversations() async throws -> [ConversationSummary] {
        fetchConversationsCallCount += 1
        if shouldFailNext {
            throw ConversationError.network(ConversationError.defaultNetworkMessage)
        }
        return conversationsToReturn
    }

    func fetchConversationDetail(id: String) async throws -> ConversationDetailResponse {
        throw ConversationError.network(ConversationError.defaultNetworkMessage)
    }

    func sendMessage(
        conversationID: String,
        body: String
    ) async throws -> SendConversationMessageResponse {
        throw ConversationError.network(ConversationError.defaultNetworkMessage)
    }

    func markConversationRead(
        conversationID: String
    ) async throws -> MarkConversationReadResponse {
        throw ConversationError.network(ConversationError.defaultNetworkMessage)
    }
}

private actor FakeRetryFavoriteRepository: FavoriteRepository {
    private let apiClient: APIClient
    private var shouldFailNext = true
    private(set) var fetchFavoritesCallCount = 0
    private let favoritesToReturn: [FavoriteItem]

    init(baseURL: URL, favorites: [FavoriteItem]) {
        self.apiClient = APIClient(baseURL: baseURL)
        self.favoritesToReturn = favorites
    }

    nonisolated func resolveMediaURL(path: String?) -> URL? {
        guard let path else {
            return nil
        }
        return apiClient.resolveMediaURL(path: path)
    }

    func setShouldFailNext(_ shouldFail: Bool) {
        shouldFailNext = shouldFail
    }

    func fetchFavorites() async throws -> [FavoriteItem] {
        fetchFavoritesCallCount += 1
        if shouldFailNext {
            throw FavoriteError.network()
        }
        return favoritesToReturn
    }

    func addFavorite(listingID: String) async throws -> AddFavoriteResponse {
        throw FavoriteError.network()
    }

    func removeFavorite(listingID: String) async throws -> RemoveFavoriteResponse {
        throw FavoriteError.network()
    }
}

// MARK: - Suite 1: Cross-Platform OpenAPI Contract (6 P0 Flows)

@Suite("Cross-Platform OpenAPI Contract (6 P0 Flows)")
struct CrossPlatformOpenAPIContractTests {
    @Test("HealthStatus and APIErrorEnvelope decode canonical OpenAPI payloads")
    func decodesHealthAndErrorEnvelope() throws {
        let healthJSON = """
            {
              "status": "ok",
              "database": "connected",
              "mailer": {
                "configured": true,
                "host": "127.0.0.1",
                "port": 11414
              },
              "timestamp": "2027-05-01T12:00:00.000Z"
            }
            """
        let health = try decodeFixture(HealthStatus.self, json: healthJSON)
        #expect(health.status == "ok")
        #expect(health.database == "connected")
        #expect(health.mailer.configured == true)
        #expect(health.mailer.host == "127.0.0.1")
        #expect(health.mailer.port == 11_414)

        let errorJSON = """
            {
              "error": {
                "code": "BOOKING_DATES_UNAVAILABLE",
                "message": "Selected dates are no longer available.",
                "details": {
                  "unavailable_dates": ["2027-05-10", "2027-05-11"]
                }
              }
            }
            """
        let envelope = try decodeFixture(APIErrorEnvelope.self, json: errorJSON)
        #expect(envelope.error.code == "BOOKING_DATES_UNAVAILABLE")
        #expect(envelope.error.message == "Selected dates are no longer available.")
    }

    @Test("AuthSessionResponse and AuthMeResponse decode seeded Host and Guest profiles")
    func decodesAuthSessionAndMeResponses() throws {
        let sessionJSON = """
            {
              "user": {
                "id": "\(contractHostID)",
                "email": "elena.host@mini-airbnb.local",
                "full_name": "Elena Vance",
                "phone": "+1-512-555-0101",
                "avatar_url": "/uploads/avatars/seed-host-elena.png",
                "bio": "Design-minded host sharing sunlit spaces in Austin.",
                "active_mode": "host",
                "role": "user",
                "created_at": "2027-04-01T08:00:00.000Z"
              },
              "token": "bearer-token-local-session"
            }
            """
        let session = try decodeFixture(AuthSessionResponse.self, json: sessionJSON)
        #expect(session.token == "bearer-token-local-session")
        #expect(session.user.email == "elena.host@mini-airbnb.local")
        #expect(session.user.fullName == "Elena Vance")
        #expect(session.user.avatarURL == "/uploads/avatars/seed-host-elena.png")
        #expect(session.user.activeMode == .host)
        #expect(session.user.role == .user)

        let meJSON = """
            {
              "user": {
                "id": "\(contractGuestID)",
                "email": "marcus.guest@mini-airbnb.local",
                "full_name": "Marcus Chen",
                "phone": null,
                "avatar_url": "/uploads/avatars/seed-guest-marcus.png",
                "bio": null,
                "active_mode": "guest",
                "role": "user",
                "created_at": "2027-04-01T09:00:00.000Z"
              }
            }
            """
        let me = try decodeFixture(AuthMeResponse.self, json: meJSON)
        #expect(me.user.id == contractGuestID)
        #expect(me.user.activeMode == .guest)
        #expect(me.user.phone == nil)
        #expect(me.user.avatarURL == "/uploads/avatars/seed-guest-marcus.png")
    }

    @Test("HostListing and HostCalendarMonthResponse decode Flow 2 listing and calendar payloads")
    func decodesHostListingAndCalendarMonth() throws {
        let hostListingJSON = """
            {
              "id": "\(contractListingID)",
              "host_id": "\(contractHostID)",
              "title": "Sunlit East Austin Loft",
              "description": "Open-plan loft near coffee roasters and local trails.",
              "property_type": "apartment",
              "city": "Austin",
              "neighborhood": "East Cesar Chavez",
              "full_address": "1402 E Cesar Chavez St, Apt 4B, Austin, TX 78702",
              "check_in_instructions": "Keypad code 4829# on the side gate.",
              "house_rules": "No smoking indoors.",
              "max_guests": 4,
              "bedrooms": 2,
              "beds": 2,
              "bathrooms": 1.5,
              "amenities": ["wifi", "kitchen", "self_checkin"],
              "nightly_price_cents": 14500,
              "cleaning_fee_cents": 3500,
              "min_nights": 2,
              "cancellation_policy": "moderate",
              "status": "published",
              "avg_rating": 4.85,
              "review_count": 2,
              "photos": [
                {
                  "id": "\(contractPhotoID)",
                  "listing_id": "\(contractListingID)",
                  "url": "/uploads/listings/seed-austin-loft-1.png",
                  "sort_order": 0,
                  "created_at": "2027-04-01T10:00:00.000Z"
                }
              ],
              "created_at": "2027-04-01T10:00:00.000Z",
              "updated_at": "2027-04-02T10:00:00.000Z"
            }
            """
        let listing = try decodeFixture(HostListing.self, json: hostListingJSON)
        #expect(listing.nightlyPriceCents == 14_500)
        #expect(listing.cleaningFeeCents == 3_500)
        #expect(listing.fullAddress == "1402 E Cesar Chavez St, Apt 4B, Austin, TX 78702")
        #expect(listing.checkInInstructions == "Keypad code 4829# on the side gate.")
        #expect(listing.cancellationPolicy == .moderate)
        #expect(listing.status == .published)
        #expect(listing.photos.first?.url == "/uploads/listings/seed-austin-loft-1.png")

        let calendarJSON = """
            {
              "listing_id": "\(contractListingID)",
              "month": "2027-05",
              "days": [
                { "date": "2027-05-01", "status": "available", "reason": null },
                { "date": "2027-05-02", "status": "blocked", "reason": "Deep cleaning" },
                { "date": "2027-05-10", "status": "confirmed", "reason": null }
              ]
            }
            """
        let calendar = try decodeFixture(HostCalendarMonthResponse.self, json: calendarJSON)
        #expect(calendar.listingID == contractListingID)
        #expect(calendar.month == "2027-05")
        #expect(calendar.days.count == 3)
        #expect(calendar.days[0].status == .available)
        #expect(calendar.days[1].status == .blocked)
        #expect(calendar.days[1].reason == "Deep cleaning")
        #expect(calendar.days[2].status == .confirmed)
    }

    @Test("PublicListingDetailResponse enforces privacy gating and ListingQuoteResponse decodes")
    func decodesPublicDetailAndQuote() throws {
        let lockedDetailJSON = """
            {
              "listing": {
                "id": "\(contractListingID)",
                "host_id": "\(contractHostID)",
                "title": "Sunlit East Austin Loft",
                "description": "Open-plan loft near coffee roasters.",
                "property_type": "apartment",
                "city": "Austin",
                "neighborhood": "East Cesar Chavez",
                "house_rules": "Quiet hours after 10 PM.",
                "max_guests": 4,
                "bedrooms": 2,
                "beds": 2,
                "bathrooms": 1.5,
                "amenities": ["wifi", "kitchen"],
                "nightly_price_cents": 14500,
                "cleaning_fee_cents": 3500,
                "min_nights": 2,
                "cancellation_policy": "moderate",
                "status": "published",
                "avg_rating": 4.85,
                "review_count": 1,
                "photos": [
                  {
                    "id": "\(contractPhotoID)",
                    "listing_id": "\(contractListingID)",
                    "url": "/uploads/listings/seed-austin-loft-1.png",
                    "sort_order": 0,
                    "created_at": "2027-04-01T10:00:00.000Z"
                  }
                ],
                "created_at": "2027-04-01T10:00:00.000Z",
                "updated_at": "2027-04-02T10:00:00.000Z",
                "host": {
                  "id": "\(contractHostID)",
                  "full_name": "Elena Vance",
                  "avatar_url": "/uploads/avatars/seed-host-elena.png"
                },
                "is_favorited": false
              },
              "calendar": {
                "month": "2027-05",
                "unavailable_dates": ["2027-05-02", "2027-05-10"]
              },
              "reviews": []
            }
            """
        let locked = try decodeFixture(PublicListingDetailResponse.self, json: lockedDetailJSON)
        #expect(locked.listing.fullAddress == nil)
        #expect(locked.listing.checkInInstructions == nil)
        #expect(locked.listing.hasUnlockedAddress == false)
        #expect(locked.calendar.unavailableDates == ["2027-05-02", "2027-05-10"])

        let unlockedDetailJSON = """
            {
              "listing": {
                "id": "\(contractListingID)",
                "host_id": "\(contractHostID)",
                "title": "Sunlit East Austin Loft",
                "description": "Open-plan loft near coffee roasters.",
                "property_type": "apartment",
                "city": "Austin",
                "neighborhood": "East Cesar Chavez",
                "house_rules": "Quiet hours after 10 PM.",
                "max_guests": 4,
                "bedrooms": 2,
                "beds": 2,
                "bathrooms": 1.5,
                "amenities": ["wifi", "kitchen"],
                "nightly_price_cents": 14500,
                "cleaning_fee_cents": 3500,
                "min_nights": 2,
                "cancellation_policy": "moderate",
                "status": "published",
                "avg_rating": 4.85,
                "review_count": 1,
                "photos": [],
                "created_at": "2027-04-01T10:00:00.000Z",
                "updated_at": "2027-04-02T10:00:00.000Z",
                "host": {
                  "id": "\(contractHostID)",
                  "full_name": "Elena Vance",
                  "avatar_url": "/uploads/avatars/seed-host-elena.png"
                },
                "full_address": "1402 E Cesar Chavez St, Apt 4B, Austin, TX 78702",
                "check_in_instructions": "Keypad code 4829# on the side gate.",
                "is_favorited": true
              },
              "calendar": {
                "month": "2027-05",
                "unavailable_dates": ["2027-05-10"]
              },
              "reviews": []
            }
            """
        let unlocked = try decodeFixture(
            PublicListingDetailResponse.self,
            json: unlockedDetailJSON
        )
        #expect(unlocked.listing.hasUnlockedAddress == true)
        #expect(unlocked.listing.fullAddress == "1402 E Cesar Chavez St, Apt 4B, Austin, TX 78702")
        #expect(unlocked.listing.checkInInstructions == "Keypad code 4829# on the side gate.")
        #expect(unlocked.listing.isFavorited == true)

        let quoteJSON = """
            {
              "quote": {
                "listing_id": "\(contractListingID)",
                "check_in": "2027-05-10",
                "check_out": "2027-05-12",
                "guests": 2,
                "nights": 2,
                "nightly_price_cents": 14500,
                "subtotal_cents": 29000,
                "cleaning_fee_cents": 3500,
                "total_price_cents": 32500,
                "available": false,
                "unavailable_dates": ["2027-05-10"],
                "reasons": [
                  {
                    "code": "DATES_UNAVAILABLE",
                    "message": "Selected dates overlap an existing booking or host block."
                  }
                ]
              }
            }
            """
        let quoteResponse = try decodeFixture(ListingQuoteResponse.self, json: quoteJSON)
        #expect(quoteResponse.quote.nights == 2)
        #expect(quoteResponse.quote.subtotalCents == 29_000)
        #expect(quoteResponse.quote.totalPriceCents == 32_500)
        #expect(quoteResponse.quote.available == false)
        #expect(quoteResponse.quote.reasons.first?.code == .datesUnavailable)
    }

    @Test("GuestBookingDetail and CancelBookingPreviewResponse decode Flow 3 and 5 payloads")
    func decodesBookingDetailAndCancelPreview() throws {
        let pendingBookingJSON = """
            {
              "id": "\(contractBookingID)",
              "listing_id": "\(contractListingID)",
              "guest_id": "\(contractGuestID)",
              "check_in": "2027-05-10",
              "check_out": "2027-05-12",
              "nights": 2,
              "guests_count": 2,
              "nightly_price_snapshot_cents": 14500,
              "cleaning_fee_snapshot_cents": 3500,
              "total_price_cents": 32500,
              "cancellation_policy_snapshot": "moderate",
              "status": "pending",
              "expires_at": "2027-05-02T12:00:00.000Z",
              "created_at": "2027-05-01T12:00:00.000Z",
              "listing": {
                "id": "\(contractListingID)",
                "title": "Sunlit East Austin Loft",
                "property_type": "apartment",
                "city": "Austin",
                "neighborhood": "East Cesar Chavez",
                "cover_photo_url": "/uploads/listings/seed-austin-loft-1.png"
              },
              "host": {
                "id": "\(contractHostID)",
                "full_name": "Elena Vance",
                "avatar_url": "/uploads/avatars/seed-host-elena.png"
              },
              "has_review": false,
              "guest_note": "Arriving around 4 PM.",
              "host_decline_reason": null,
              "cancel_reason": null,
              "cancel_penalty_type": null,
              "cancel_penalty_cents": null,
              "confirmed_at": null,
              "cancelled_at": null,
              "updated_at": "2027-05-01T12:00:00.000Z",
              "review": null
            }
            """
        let pendingBooking = try decodeFixture(GuestBookingDetail.self, json: pendingBookingJSON)
        #expect(pendingBooking.status == .pending)
        #expect(pendingBooking.hasUnlockedAddress == false)
        #expect(pendingBooking.fullAddress == nil)
        #expect(pendingBooking.checkInInstructions == nil)

        let confirmedBookingJSON = """
            {
              "id": "\(contractBookingID)",
              "listing_id": "\(contractListingID)",
              "guest_id": "\(contractGuestID)",
              "check_in": "2027-05-10",
              "check_out": "2027-05-12",
              "nights": 2,
              "guests_count": 2,
              "nightly_price_snapshot_cents": 14500,
              "cleaning_fee_snapshot_cents": 3500,
              "total_price_cents": 32500,
              "cancellation_policy_snapshot": "moderate",
              "status": "confirmed",
              "expires_at": "2027-05-02T12:00:00.000Z",
              "created_at": "2027-05-01T12:00:00.000Z",
              "listing": {
                "id": "\(contractListingID)",
                "title": "Sunlit East Austin Loft",
                "property_type": "apartment",
                "city": "Austin",
                "neighborhood": "East Cesar Chavez",
                "cover_photo_url": "/uploads/listings/seed-austin-loft-1.png"
              },
              "host": {
                "id": "\(contractHostID)",
                "full_name": "Elena Vance",
                "avatar_url": "/uploads/avatars/seed-host-elena.png"
              },
              "has_review": false,
              "guest_note": "Arriving around 4 PM.",
              "host_decline_reason": null,
              "cancel_reason": null,
              "cancel_penalty_type": null,
              "cancel_penalty_cents": null,
              "confirmed_at": "2027-05-01T14:00:00.000Z",
              "cancelled_at": null,
              "updated_at": "2027-05-01T14:00:00.000Z",
              "full_address": "1402 E Cesar Chavez St, Apt 4B, Austin, TX 78702",
              "check_in_instructions": "Keypad code 4829# on the side gate.",
              "review": null
            }
            """
        let booking = try decodeFixture(GuestBookingDetail.self, json: confirmedBookingJSON)
        #expect(booking.status == .confirmed)
        #expect(booking.totalPriceCents == 32_500)
        #expect(booking.hasUnlockedAddress == true)
        #expect(booking.fullAddress == "1402 E Cesar Chavez St, Apt 4B, Austin, TX 78702")

        let allStatuses = Set(BookingStatus.allCases.map(\.rawValue))
        #expect(
            allStatuses == [
                "pending",
                "confirmed",
                "declined",
                "cancelled_by_guest",
                "cancelled_by_host",
                "expired",
                "completed",
            ]
        )

        let cancelPreviewJSON = """
            {
              "preview": {
                "booking_id": "\(contractBookingID)",
                "status": "confirmed",
                "cancellation_policy": "moderate",
                "cancel_penalty_type": "late_cancel",
                "cancel_penalty_cents": 16250,
                "total_price_cents": 32500,
                "nightly_price_snapshot_cents": 14500,
                "free_cancel_deadline": "2027-05-05T00:00:00.000Z",
                "evaluated_at": "2027-05-08T10:00:00.000Z"
              }
            }
            """
        let previewResponse = try decodeFixture(
            CancelBookingPreviewResponse.self,
            json: cancelPreviewJSON
        )
        #expect(previewResponse.preview.bookingID == contractBookingID)
        #expect(previewResponse.preview.cancelPenaltyType == .lateCancel)
        #expect(previewResponse.preview.cancelPenaltyCents == 16_250)
        #expect(previewResponse.preview.totalPriceCents == 32_500)

        let freeCancelPreviewJSON = """
            {
              "preview": {
                "booking_id": "\(contractBookingID)",
                "status": "pending",
                "cancellation_policy": "flexible",
                "cancel_penalty_type": "free_cancel",
                "cancel_penalty_cents": 0,
                "total_price_cents": 32500,
                "nightly_price_snapshot_cents": 14500,
                "free_cancel_deadline": "2027-05-09T00:00:00.000Z",
                "evaluated_at": "2027-05-01T14:00:00.000Z"
              }
            }
            """
        let freePreview = try decodeFixture(
            CancelBookingPreviewResponse.self,
            json: freeCancelPreviewJSON
        )
        #expect(freePreview.preview.cancelPenaltyType == .freeCancel)
        #expect(freePreview.preview.cancelPenaltyCents == 0)
    }

    @Test("ConversationDetailResponse and NotificationsListResponse decode Flow 4 payloads")
    func decodesConversationDetailAndNotifications() throws {
        let conversationJSON = """
            {
              "conversation": {
                "id": "\(contractConversationID)",
                "listing_id": "\(contractListingID)",
                "booking_id": "\(contractBookingID)",
                "guest_id": "\(contractGuestID)",
                "host_id": "\(contractHostID)",
                "viewer_role": "guest",
                "listing": {
                  "id": "\(contractListingID)",
                  "title": "Sunlit East Austin Loft",
                  "property_type": "apartment",
                  "city": "Austin",
                  "neighborhood": "East Cesar Chavez",
                  "cover_photo_url": "/uploads/listings/seed-austin-loft-1.png"
                },
                "booking": {
                  "id": "\(contractBookingID)",
                  "check_in": "2027-05-10",
                  "check_out": "2027-05-12",
                  "status": "confirmed"
                },
                "counterpart": {
                  "id": "\(contractHostID)",
                  "full_name": "Elena Vance",
                  "avatar_url": "/uploads/avatars/seed-host-elena.png"
                },
                "last_message": {
                  "id": "\(contractMessageID)",
                  "sender_id": "\(contractHostID)",
                  "body": "Looking forward to hosting you!",
                  "created_at": "2027-05-02T14:00:00.000Z"
                },
                "unread_count": 1,
                "last_message_at": "2027-05-02T14:00:00.000Z",
                "created_at": "2027-05-01T12:30:00.000Z"
              },
              "messages": [
                {
                  "id": "\(contractMessageID)",
                  "conversation_id": "\(contractConversationID)",
                  "sender_id": "\(contractHostID)",
                  "body": "Looking forward to hosting you!",
                  "read_at": null,
                  "created_at": "2027-05-02T14:00:00.000Z"
                }
              ]
            }
            """
        let conversationDetail = try decodeFixture(
            ConversationDetailResponse.self,
            json: conversationJSON
        )
        #expect(conversationDetail.conversation.viewerRole == .guest)
        #expect(conversationDetail.conversation.unreadCount == 1)
        #expect(conversationDetail.messages.count == 1)
        #expect(conversationDetail.messages[0].readAt == nil)

        let notificationsJSON = """
            {
              "notifications": [
                {
                  "id": "\(contractNotificationID)",
                  "user_id": "\(contractHostID)",
                  "type": "new_review",
                  "title": "New 5-star review",
                  "body": "Marcus left a review on Sunlit East Austin Loft.",
                  "reference_type": "listing",
                  "reference_id": "\(contractListingID)",
                  "target_role": "host",
                  "read_at": null,
                  "created_at": "2027-05-14T10:00:00.000Z"
                }
              ],
              "unread_count": 1
            }
            """
        let notifications = try decodeFixture(
            NotificationsListResponse.self,
            json: notificationsJSON
        )
        #expect(notifications.unreadCount == 1)
        #expect(notifications.notifications.count == 1)
        #expect(notifications.notifications[0].type == .newReview)
        #expect(notifications.notifications[0].referenceType == .listing)
        #expect(notifications.notifications[0].navigationTarget == .listing(id: contractListingID))
    }

    @Test("Favorites and review responses decode Flow 6 OpenAPI payloads")
    func decodesFavoritesAndReviews() throws {
        let favoritesJSON = """
            {
              "favorites": [
                {
                  "listing": {
                    "id": "\(contractListingID)",
                    "host_id": "\(contractHostID)",
                    "title": "Sunlit East Austin Loft",
                    "description": "Open-plan loft near coffee roasters.",
                    "property_type": "apartment",
                    "city": "Austin",
                    "neighborhood": "East Cesar Chavez",
                    "house_rules": "Quiet hours after 10 PM.",
                    "max_guests": 4,
                    "bedrooms": 2,
                    "beds": 2,
                    "bathrooms": 1.5,
                    "amenities": ["wifi", "kitchen"],
                    "nightly_price_cents": 14500,
                    "cleaning_fee_cents": 3500,
                    "min_nights": 2,
                    "cancellation_policy": "moderate",
                    "status": "published",
                    "avg_rating": 5.0,
                    "review_count": 1,
                    "photos": [
                      {
                        "id": "\(contractPhotoID)",
                        "listing_id": "\(contractListingID)",
                        "url": "/uploads/listings/seed-austin-loft-1.png",
                        "sort_order": 0,
                        "created_at": "2027-04-01T10:00:00.000Z"
                      }
                    ],
                    "created_at": "2027-04-01T10:00:00.000Z",
                    "updated_at": "2027-04-02T10:00:00.000Z",
                    "is_favorited": true
                  },
                  "favorited_at": "2027-05-01T15:00:00.000Z"
                }
              ]
            }
            """
        let favorites = try decodeFixture(FavoritesListResponse.self, json: favoritesJSON)
        #expect(favorites.favorites.count == 1)
        #expect(favorites.favorites[0].listing.isFavorited == true)
        #expect(favorites.favorites[0].favoritedAt == "2027-05-01T15:00:00.000Z")

        let createReviewJSON = """
            {
              "review": {
                "id": "\(contractReviewID)",
                "booking_id": "\(contractBookingID)",
                "listing_id": "\(contractListingID)",
                "guest_id": "\(contractGuestID)",
                "rating": 5,
                "comment": "Spotless loft with effortless check-in and great natural light.",
                "host_reply": null,
                "host_replied_at": null,
                "created_at": "2027-05-14T10:00:00.000Z",
                "guest": {
                  "id": "\(contractGuestID)",
                  "full_name": "Marcus Chen",
                  "avatar_url": "/uploads/avatars/seed-guest-marcus.png"
                }
              },
              "listing_rating": {
                "listing_id": "\(contractListingID)",
                "avg_rating": 5.0,
                "review_count": 1
              }
            }
            """
        let createdReview = try decodeFixture(
            CreateBookingReviewResponse.self,
            json: createReviewJSON
        )
        #expect(createdReview.review.rating == 5)
        #expect(createdReview.review.hasHostReply == false)
        #expect(createdReview.listingRating.avgRating == 5.0)
        #expect(createdReview.listingRating.reviewCount == 1)

        let hostReviewsJSON = """
            {
              "reviews": [
                {
                  "id": "\(contractReviewID)",
                  "booking_id": "\(contractBookingID)",
                  "listing_id": "\(contractListingID)",
                  "guest_id": "\(contractGuestID)",
                  "rating": 5,
                  "comment": "Spotless loft with effortless check-in and great natural light.",
                  "host_reply": "Thank you for staying with us, Marcus!",
                  "host_replied_at": "2027-05-15T09:30:00.000Z",
                  "created_at": "2027-05-14T10:00:00.000Z",
                  "guest": {
                    "id": "\(contractGuestID)",
                    "full_name": "Marcus Chen",
                    "avatar_url": "/uploads/avatars/seed-guest-marcus.png"
                  },
                  "listing": {
                    "id": "\(contractListingID)",
                    "title": "Sunlit East Austin Loft",
                    "city": "Austin",
                    "neighborhood": "East Cesar Chavez",
                    "cover_photo_url": "/uploads/listings/seed-austin-loft-1.png"
                  }
                }
              ]
            }
            """
        let hostReviews = try decodeFixture(HostReviewsResponse.self, json: hostReviewsJSON)
        #expect(hostReviews.reviews.count == 1)
        #expect(hostReviews.reviews[0].hasHostReply == true)
        #expect(hostReviews.reviews[0].hostReply == "Thank you for staying with us, Marcus!")
        #expect(
            hostReviews.reviews[0].listing.coverPhotoURL
                == "/uploads/listings/seed-austin-loft-1.png"
        )
    }
}

// MARK: - Suite 2: Media URL Resolution, USD Cents & ISO Date Formatters

@Suite("Cross-Platform Media URL, USD Cents & ISO Date NFRs")
struct CrossPlatformMediaAndFormattingNfrTests {
    @Test("APIClient resolves seeded upload paths and rejects traversal or external URLs")
    func resolvesSeededMediaURLsSafely() throws {
        let baseURL = try makeLocalBaseURL()
        let apiClient = APIClient(baseURL: baseURL)

        let avatarURL = apiClient.resolveMediaURL(path: "/uploads/avatars/seed-host-elena.png")
        #expect(
            avatarURL?.absoluteString
                == "http://127.0.0.1:23313/uploads/avatars/seed-host-elena.png"
        )

        let listingPhotoURL = apiClient.resolveMediaURL(
            path: "/uploads/listings/seed-austin-loft-1.png"
        )
        #expect(
            listingPhotoURL?.absoluteString
                == "http://127.0.0.1:23313/uploads/listings/seed-austin-loft-1.png"
        )

        #expect(apiClient.resolveMediaURL(path: "../etc/passwd") == nil)
        #expect(apiClient.resolveMediaURL(path: "/uploads/listings/../secret.png") == nil)
        #expect(
            apiClient.resolveMediaURL(
                path: "https://evil.example/uploads/listings/seed-austin-loft-1.png"
            ) == nil
        )
        #expect(apiClient.resolveMediaURL(path: "//evil.example/uploads/a.png") == nil)
        #expect(apiClient.resolveMediaURL(path: "/api/v1/health") == nil)
        #expect(apiClient.resolveMediaURL(path: "") == nil)

        #expect(APIClient.parseBaseURL("$(API_BASE_URL)", fallback: baseURL) == baseURL)
        #expect(APIClient.parseBaseURL("http://127.0.0.1:23313/", fallback: baseURL) == baseURL)
    }

    @Test("USD integer cents and ISO calendar date formatters follow en_US NFR spec")
    func formatsUsdCentsAndIsoDates() {
        #expect(formatUsdCents(14_500) == "$145")
        #expect(formatNightlyRate(14_500) == "$145 / night")
        #expect(formatUsdCents(26_500) == "$265")
        #expect(formatUsdCents(14_550) == "$145.50")
        #expect(formatUsdCents(125_000) == "$1,250")
        #expect(formatUsdCents(0) == "$0")

        #expect(formatIsoDate("2027-05-10") == "May 10, 2027")
        #expect(formatIsoDate("2028-02-29") == "Feb 29, 2028")
        #expect(formatIsoDate("2027-02-29") == nil)
        #expect(formatIsoDate("2027-05-10T00:00:00Z") == nil)
    }
}

// MARK: - Suite 3: Offline Network Error & Retry Recovery

@Suite("Offline Network Error & Retry Recovery")
@MainActor
struct OfflineRetryRecoveryNfrTests {
    @Test("SearchViewModel surfaces offline error and recovers on retryLastAction")
    func searchViewModelRecoversAfterOfflineRetry() async throws {
        let baseURL = try makeLocalBaseURL()
        let repository = FakeRetryExploreRepository(
            baseURL: baseURL,
            listings: [makeSeededPublicListingSummary()]
        )
        let viewModel = SearchViewModel(repository: repository)

        await viewModel.applySearch()
        #expect(await repository.searchCallCount == 1)
        #expect(viewModel.hasLoaded == false)
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)
        #expect(viewModel.listings.isEmpty)
        let errorMessage = try #require(viewModel.bannerError)
        #expect(errorMessage.contains("Retry"))

        await repository.setShouldFailNext(false)
        await viewModel.retryLastAction()

        #expect(await repository.searchCallCount == 2)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.listings.count == 1)
        #expect(viewModel.listings[0].title == "Sunlit East Austin Loft")
    }

    @Test("TripsViewModel surfaces offline error and recovers on retry")
    func tripsViewModelRecoversAfterOfflineRetry() async throws {
        let baseURL = try makeLocalBaseURL()
        let repository = FakeRetryBookingRepository(
            baseURL: baseURL,
            trips: [makeSeededGuestBookingSummary()]
        )
        let viewModel = TripsViewModel(repository: repository)

        await viewModel.loadInitialIfNeeded()
        #expect(await repository.fetchTripsCallCount == 1)
        #expect(viewModel.hasLoaded == false)
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)
        #expect(viewModel.trips.isEmpty)
        let errorMessage = try #require(viewModel.bannerError)
        #expect(errorMessage.contains("Retry"))

        await repository.setShouldFailNext(false)
        await viewModel.retry()

        #expect(await repository.fetchTripsCallCount == 2)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.trips.count == 1)
        #expect(viewModel.trips[0].id == contractBookingID)
    }

    @Test("InboxViewModel surfaces offline error and recovers on retry")
    func inboxViewModelRecoversAfterOfflineRetry() async throws {
        let baseURL = try makeLocalBaseURL()
        let repository = FakeRetryConversationRepository(
            baseURL: baseURL,
            conversations: [makeSeededConversationSummary()]
        )
        let viewModel = InboxViewModel(repository: repository)

        await viewModel.loadInitialIfNeeded()
        #expect(await repository.fetchConversationsCallCount == 1)
        #expect(viewModel.hasLoaded == false)
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)
        #expect(viewModel.conversations.isEmpty)
        let errorMessage = try #require(viewModel.bannerError)
        #expect(errorMessage.contains("Retry"))

        await repository.setShouldFailNext(false)
        await viewModel.retry()

        #expect(await repository.fetchConversationsCallCount == 2)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.conversations.count == 1)
        #expect(viewModel.conversations[0].id == contractConversationID)
    }

    @Test("WishlistViewModel surfaces offline error and recovers on retry")
    func wishlistViewModelRecoversAfterOfflineRetry() async throws {
        let baseURL = try makeLocalBaseURL()
        let repository = FakeRetryFavoriteRepository(
            baseURL: baseURL,
            favorites: [makeSeededFavoriteItem()]
        )
        let viewModel = WishlistViewModel(repository: repository)

        await viewModel.loadInitialIfNeeded()
        #expect(await repository.fetchFavoritesCallCount == 1)
        #expect(viewModel.hasLoaded == false)
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.canRetry == true)
        #expect(viewModel.favorites.isEmpty)
        let errorMessage = try #require(viewModel.bannerError)
        #expect(errorMessage.contains("Retry"))

        await repository.setShouldFailNext(false)
        await viewModel.retry()

        #expect(await repository.fetchFavoritesCallCount == 2)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.favorites.count == 1)
        #expect(viewModel.isFavorited(listingID: contractListingID) == true)
    }
}
