import Foundation
import MiniAirbnbCore
import Testing

private let sampleExploreListingID = "22222222-2222-4222-8222-222222222222"
private let sampleExploreHostID = "33333333-3333-4333-8333-333333333333"

private func makeExploreBaseURL() throws -> URL {
    try #require(URL(string: "http://127.0.0.1:23313"))
}

private func makeExploreHTTPResponse(url: URL, statusCode: Int) throws -> HTTPURLResponse {
    try #require(
        HTTPURLResponse(
            url: url,
            statusCode: statusCode,
            httpVersion: nil,
            headerFields: ["Content-Type": "application/json"]
        )
    )
}

private func makeSamplePublicListingSummary(
    id: String = sampleExploreListingID,
    title: String = "Sunny Mission Loft",
    city: String = "San Francisco",
    neighborhood: String = "Mission District",
    nightlyPriceCents: Int = 12_000,
    cleaningFeeCents: Int = 2_500,
    photos: [ListingPhoto]? = nil
) -> PublicListingSummary {
    let defaultPhotos = [
        ListingPhoto(
            id: "photo-2",
            listingID: id,
            url: "/uploads/listings/second.jpg",
            sortOrder: 1,
            createdAt: "2027-05-01T10:01:00.000Z"
        ),
        ListingPhoto(
            id: "photo-1",
            listingID: id,
            url: "/uploads/listings/cover.jpg",
            sortOrder: 0,
            createdAt: "2027-05-01T10:00:00.000Z"
        ),
    ]

    return PublicListingSummary(
        id: id,
        hostID: sampleExploreHostID,
        title: title,
        description: "Bright loft close to transit and coffee shops.",
        propertyType: .apartment,
        city: city,
        neighborhood: neighborhood,
        houseRules: "Quiet hours after 10 PM.",
        maxGuests: 4,
        bedrooms: 2,
        beds: 2,
        bathrooms: 1.5,
        amenities: [.wifi, .kitchen],
        nightlyPriceCents: nightlyPriceCents,
        cleaningFeeCents: cleaningFeeCents,
        minNights: 2,
        cancellationPolicy: .moderate,
        status: .published,
        avgRating: 4.8,
        reviewCount: 12,
        photos: photos ?? defaultPhotos,
        createdAt: "2027-05-01T10:00:00.000Z",
        updatedAt: "2027-05-02T10:00:00.000Z"
    )
}

private func makeSamplePublicListingDetail(
    id: String = sampleExploreListingID,
    title: String = "Sunny Mission Loft",
    nightlyPriceCents: Int = 12_000,
    cleaningFeeCents: Int = 2_500
) -> PublicListingDetail {
    PublicListingDetail(
        id: id,
        hostID: sampleExploreHostID,
        title: title,
        description: "Bright loft close to transit and coffee shops.",
        propertyType: .apartment,
        city: "San Francisco",
        neighborhood: "Mission District",
        houseRules: "Quiet hours after 10 PM.",
        maxGuests: 4,
        bedrooms: 2,
        beds: 2,
        bathrooms: 1.5,
        amenities: [.wifi, .kitchen, .workspace],
        nightlyPriceCents: nightlyPriceCents,
        cleaningFeeCents: cleaningFeeCents,
        minNights: 2,
        cancellationPolicy: .moderate,
        status: .published,
        avgRating: 4.9,
        reviewCount: 18,
        photos: [
            ListingPhoto(
                id: "photo-2",
                listingID: id,
                url: "/uploads/listings/second.jpg",
                sortOrder: 1,
                createdAt: "2027-05-01T10:01:00.000Z"
            ),
            ListingPhoto(
                id: "photo-1",
                listingID: id,
                url: "/uploads/listings/cover.jpg",
                sortOrder: 0,
                createdAt: "2027-05-01T10:00:00.000Z"
            ),
        ],
        createdAt: "2027-05-01T10:00:00.000Z",
        updatedAt: "2027-05-02T10:00:00.000Z",
        host: PublicListingHost(
            id: sampleExploreHostID,
            fullName: "Jordan Host",
            avatarURL: "/uploads/avatars/jordan.jpg"
        )
    )
}

private actor FakeExploreRepository: ExploreRepository {
    struct DetailCall: Equatable, Sendable {
        let id: String
        let month: String?
    }

    struct QuoteCall: Equatable, Sendable {
        let listingID: String
        let checkIn: String
        let checkOut: String
        let guests: Int
    }

    nonisolated let apiBaseURL: URL

    var searchHandler: (@Sendable (ListingSearchQuery) async throws -> [PublicListingSummary])?
    var searchResponses: [Result<[PublicListingSummary], Error>] = []
    var detailResponses: [Result<PublicListingDetailResponse, Error>] = []
    var quoteResponses: [Result<ListingQuote, Error>] = []

    private(set) var searchCalls: [ListingSearchQuery] = []
    private(set) var detailCalls: [DetailCall] = []
    private(set) var quoteCalls: [QuoteCall] = []

    init(baseURL: URL) {
        self.apiBaseURL = baseURL
    }

    nonisolated func resolveMediaURL(path: String?) -> URL? {
        guard let path else {
            return nil
        }
        return APIClient(baseURL: apiBaseURL).resolveMediaURL(path: path)
    }

    func setSearchHandler(
        _ handler: (@Sendable (ListingSearchQuery) async throws -> [PublicListingSummary])?
    ) {
        searchHandler = handler
    }

    func enqueueSearch(_ result: Result<[PublicListingSummary], Error>) {
        searchResponses.append(result)
    }

    func enqueueDetail(_ result: Result<PublicListingDetailResponse, Error>) {
        detailResponses.append(result)
    }

    func enqueueQuote(_ result: Result<ListingQuote, Error>) {
        quoteResponses.append(result)
    }

    func searchListings(query: ListingSearchQuery) async throws -> [PublicListingSummary] {
        searchCalls.append(query)
        if let searchHandler {
            return try await searchHandler(query)
        }
        guard !searchResponses.isEmpty else {
            throw ExploreError.invalidResponse
        }
        return try searchResponses.removeFirst().get()
    }

    func fetchListingDetail(
        id: String,
        month: String?
    ) async throws -> PublicListingDetailResponse {
        detailCalls.append(DetailCall(id: id, month: month))
        guard !detailResponses.isEmpty else {
            throw ExploreError.invalidResponse
        }
        return try detailResponses.removeFirst().get()
    }

    func fetchListingQuote(
        listingID: String,
        checkIn: String,
        checkOut: String,
        guests: Int
    ) async throws -> ListingQuote {
        quoteCalls.append(
            QuoteCall(
                listingID: listingID,
                checkIn: checkIn,
                checkOut: checkOut,
                guests: guests
            )
        )
        guard !quoteResponses.isEmpty else {
            throw ExploreError.invalidResponse
        }
        return try quoteResponses.removeFirst().get()
    }
}

private actor RequestRecorder {
    private(set) var requests: [URLRequest] = []

    func append(_ request: URLRequest) {
        requests.append(request)
    }
}

private actor OutOfOrderGate {
    private var firstStartedContinuation: CheckedContinuation<Void, Never>?
    private var releaseFirstContinuation: CheckedContinuation<Void, Never>?
    private var firstHasStarted = false
    private var firstIsReleased = false

    func waitUntilFirstStarts() async {
        if firstHasStarted {
            return
        }
        await withCheckedContinuation { continuation in
            firstStartedContinuation = continuation
        }
    }

    func markFirstStartedAndWaitForRelease() async {
        firstHasStarted = true
        firstStartedContinuation?.resume()
        firstStartedContinuation = nil

        if firstIsReleased {
            return
        }
        await withCheckedContinuation { continuation in
            releaseFirstContinuation = continuation
        }
    }

    func releaseFirst() {
        firstIsReleased = true
        releaseFirstContinuation?.resume()
        releaseFirstContinuation = nil
    }
}

// MARK: - DTO & APIClient Contract Tests

@Suite("Explore DTO and APIClient contract")
struct ExploreAPIClientTests {
    @Test("decodes PublicListingDetailResponse and strips private fields")
    func decodesPublicListingDetailResponseAndOmitsPrivateFields() throws {
        let json = """
            {
              "listing": {
                "id": "\(sampleExploreListingID)",
                "host_id": "\(sampleExploreHostID)",
                "title": "Sunny Mission Loft",
                "description": "Bright loft close to transit.",
                "property_type": "apartment",
                "city": "San Francisco",
                "neighborhood": "Mission District",
                "full_address": "123 Secret Street",
                "check_in_instructions": "Lockbox 9999",
                "house_rules": "No smoking",
                "max_guests": 4,
                "bedrooms": 2,
                "beds": 2,
                "bathrooms": 1.5,
                "amenities": ["wifi", "kitchen", "self_checkin"],
                "nightly_price_cents": 12000,
                "cleaning_fee_cents": 2500,
                "min_nights": 2,
                "cancellation_policy": "moderate",
                "status": "published",
                "avg_rating": 4.85,
                "review_count": 14,
                "photos": [
                  {
                    "id": "photo-b",
                    "listing_id": "\(sampleExploreListingID)",
                    "url": "/uploads/listings/second.jpg",
                    "sort_order": 1,
                    "created_at": "2027-05-01T10:01:00.000Z"
                  },
                  {
                    "id": "photo-a",
                    "listing_id": "\(sampleExploreListingID)",
                    "url": "/uploads/listings/first.jpg",
                    "sort_order": 0,
                    "created_at": "2027-05-01T10:00:00.000Z"
                  }
                ],
                "created_at": "2027-05-01T10:00:00.000Z",
                "updated_at": "2027-05-02T10:00:00.000Z",
                "host": {
                  "id": "\(sampleExploreHostID)",
                  "full_name": "Jordan Host",
                  "avatar_url": "/uploads/avatars/jordan.jpg",
                  "email": "secret@example.com",
                  "phone": "+15550001111"
                }
              },
              "calendar": {
                "month": "2027-06",
                "unavailable_dates": ["2027-06-10", "2027-06-11"]
              }
            }
            """

        let decoded = try JSONDecoder().decode(
            PublicListingDetailResponse.self,
            from: Data(json.utf8)
        )

        #expect(decoded.listing.id == sampleExploreListingID)
        #expect(decoded.listing.city == "San Francisco")
        #expect(decoded.listing.neighborhood == "Mission District")
        #expect(decoded.listing.fullAddress == "123 Secret Street")
        #expect(decoded.listing.checkInInstructions == "Lockbox 9999")
        #expect(decoded.listing.hasUnlockedAddress == true)
        #expect(decoded.listing.host.fullName == "Jordan Host")
        #expect(decoded.listing.host.avatarURL == "/uploads/avatars/jordan.jpg")
        #expect(decoded.listing.sortedPhotos.map(\.id) == ["photo-a", "photo-b"])
        #expect(decoded.listing.coverPhoto?.url == "/uploads/listings/first.jpg")
        #expect(decoded.calendar.month == "2027-06")
        #expect(decoded.calendar.unavailableDates == ["2027-06-10", "2027-06-11"])

        // PublicListingHost always strips host email/phone, even when the address fields are unlocked.
        let reencoded = try JSONEncoder().encode(decoded)
        let reencodedText = try #require(String(data: reencoded, encoding: .utf8))
        #expect(!reencodedText.contains("secret@example.com"))
        #expect(!reencodedText.contains("+15550001111"))

        // When API omits unlocked address keys (public caller), model keeps them nil and omits on encode.
        let publicOnlyJSON =
            json
            .replacingOccurrences(of: "\"full_address\": \"123 Secret Street\",\n", with: "")
            .replacingOccurrences(
                of: "\"check_in_instructions\": \"Lockbox 9999\",\n",
                with: ""
            )
        let publicDecoded = try JSONDecoder().decode(
            PublicListingDetailResponse.self,
            from: Data(publicOnlyJSON.utf8)
        )
        #expect(publicDecoded.listing.fullAddress == nil)
        #expect(publicDecoded.listing.checkInInstructions == nil)
        #expect(publicDecoded.listing.hasUnlockedAddress == false)
        let publicReencoded = try JSONEncoder().encode(publicDecoded)
        let publicReencodedText = try #require(String(data: publicReencoded, encoding: .utf8))
        #expect(!publicReencodedText.contains("full_address"))
        #expect(!publicReencodedText.contains("check_in_instructions"))
    }

    @Test("decodes ListingQuoteResponse for available and constrained stays")
    func decodesListingQuoteResponse() throws {
        let json = """
            {
              "quote": {
                "listing_id": "\(sampleExploreListingID)",
                "check_in": "2027-06-10",
                "check_out": "2027-06-11",
                "guests": 6,
                "nights": 1,
                "nightly_price_cents": 12000,
                "subtotal_cents": 12000,
                "cleaning_fee_cents": 2500,
                "total_price_cents": 14500,
                "available": false,
                "unavailable_dates": ["2027-06-10"],
                "reasons": [
                  {
                    "code": "DATES_UNAVAILABLE",
                    "message": "Selected dates include unavailable nights."
                  },
                  {
                    "code": "BELOW_MIN_NIGHTS",
                    "message": "Minimum stay is 2 nights."
                  },
                  {
                    "code": "EXCEEDS_MAX_GUESTS",
                    "message": "Maximum guests allowed is 4."
                  }
                ]
              }
            }
            """

        let decoded = try JSONDecoder().decode(ListingQuoteResponse.self, from: Data(json.utf8))
        #expect(decoded.quote.listingID == sampleExploreListingID)
        #expect(decoded.quote.nights == 1)
        #expect(decoded.quote.subtotalCents == 12_000)
        #expect(decoded.quote.cleaningFeeCents == 2_500)
        #expect(decoded.quote.totalPriceCents == 14_500)
        #expect(decoded.quote.available == false)
        #expect(decoded.quote.unavailableDates == ["2027-06-10"])
        #expect(
            decoded.quote.reasons.map(\.code) == [
                .datesUnavailable,
                .belowMinNights,
                .exceedsMaxGuests,
            ]
        )
    }

    @Test("searchPublicListings builds query parameters cleanly with cookies disabled")
    func searchPublicListingsBuildsQueryParameters() async throws {
        let baseURL = try makeExploreBaseURL()
        let recorder = RequestRecorder()
        let payload = PublicListingsResponse(listings: [makeSamplePublicListingSummary()])
        let responseData = try JSONEncoder().encode(payload)

        let client = APIClient(baseURL: baseURL) { request in
            await recorder.append(request)
            let url = try #require(request.url)
            let response = try makeExploreHTTPResponse(url: url, statusCode: 200)
            return (responseData, response)
        }

        let query = ListingSearchQuery(
            query: "  Mission  ",
            checkIn: "2027-06-10",
            checkOut: "2027-06-13",
            guests: 3,
            minPriceCents: 10_000,
            maxPriceCents: 25_000,
            propertyType: .apartment,
            amenities: [.wifi, .kitchen, .wifi],
            sort: .priceAsc
        )
        let response = try await client.searchPublicListings(query: query)
        #expect(response.listings.count == 1)

        let defaultResponse = try await client.searchPublicListings(query: ListingSearchQuery())
        #expect(defaultResponse.listings.count == 1)

        let requests = await recorder.requests
        #expect(requests.count == 2)

        let filteredRequest = requests[0]
        #expect(filteredRequest.httpMethod == "GET")
        #expect(filteredRequest.httpShouldHandleCookies == false)
        #expect(filteredRequest.cachePolicy == .reloadIgnoringLocalCacheData)
        #expect(filteredRequest.value(forHTTPHeaderField: "Authorization") == nil)

        let filteredURL = try #require(filteredRequest.url)
        let components = try #require(
            URLComponents(url: filteredURL, resolvingAgainstBaseURL: false)
        )
        #expect(components.path == "/api/v1/listings")
        let items = Dictionary(
            uniqueKeysWithValues: (components.queryItems ?? []).map { ($0.name, $0.value ?? "") }
        )
        #expect(items["q"] == "Mission")
        #expect(items["check_in"] == "2027-06-10")
        #expect(items["check_out"] == "2027-06-13")
        #expect(items["guests"] == "3")
        #expect(items["min_price_cents"] == "10000")
        #expect(items["max_price_cents"] == "25000")
        #expect(items["property_type"] == "apartment")
        #expect(items["amenities"] == "wifi,kitchen")
        #expect(items["sort"] == "price_asc")

        let defaultURL = try #require(requests[1].url)
        let defaultComponents = try #require(
            URLComponents(url: defaultURL, resolvingAgainstBaseURL: false)
        )
        #expect(defaultComponents.path == "/api/v1/listings")
        #expect(defaultComponents.queryItems == nil)
    }

    @Test("fetchPublicListingDetail and fetchListingQuote map 404, 400, network, and cancellation")
    func detailAndQuoteRequestsAndErrorMapping() async throws {
        let baseURL = try makeExploreBaseURL()
        let recorder = RequestRecorder()

        let detailPayload = PublicListingDetailResponse(
            listing: makeSamplePublicListingDetail(),
            calendar: PublicListingCalendarMonth(
                month: "2027-06",
                unavailableDates: ["2027-06-14"]
            )
        )
        let detailData = try JSONEncoder().encode(detailPayload)

        let client = APIClient(baseURL: baseURL) { request in
            await recorder.append(request)
            let url = try #require(request.url)
            if url.path.hasSuffix("/missing-id") {
                let notFoundData = Data(
                    #"{"error":{"code":"NOT_FOUND","message":"Listing not found."}}"#.utf8
                )
                return (notFoundData, try makeExploreHTTPResponse(url: url, statusCode: 404))
            }
            if url.path.hasSuffix("/quote") {
                let validationData = Data(
                    #"{"error":{"code":"VALIDATION_ERROR","message":"Invalid quote parameters.","details":{"issues":[{"path":"guests","message":"Must be <= 50"}]}}}"#
                        .utf8
                )
                return (validationData, try makeExploreHTTPResponse(url: url, statusCode: 400))
            }
            return (detailData, try makeExploreHTTPResponse(url: url, statusCode: 200))
        }

        let detail = try await client.fetchPublicListingDetail(
            id: sampleExploreListingID,
            month: "2027-06"
        )
        #expect(detail.listing.id == sampleExploreListingID)
        #expect(detail.calendar.unavailableDates == ["2027-06-14"])

        await #expect(throws: ExploreError.notFound) {
            _ = try await client.fetchPublicListingDetail(id: "missing-id", month: nil)
        }

        do {
            _ = try await client.fetchListingQuote(
                listingID: sampleExploreListingID,
                checkIn: "2027-06-10",
                checkOut: "2027-06-13",
                guests: 99
            )
            Issue.record("Expected validation serverError for invalid quote request.")
        } catch let error as ExploreError {
            #expect(error.statusCode == 400)
            #expect(error.errorCode == "VALIDATION_ERROR")
            #expect(error.fieldErrors["guests"] == "Must be <= 50")
        }

        let requests = await recorder.requests
        #expect(requests.count == 3)
        let quoteURL = try #require(requests[2].url)
        let quoteComponents = try #require(
            URLComponents(url: quoteURL, resolvingAgainstBaseURL: false)
        )
        #expect(quoteComponents.path == "/api/v1/listings/\(sampleExploreListingID)/quote")
        let quoteQuery = Dictionary(
            uniqueKeysWithValues: (quoteComponents.queryItems ?? []).map {
                ($0.name, $0.value ?? "")
            }
        )
        #expect(quoteQuery["check_in"] == "2027-06-10")
        #expect(quoteQuery["check_out"] == "2027-06-13")
        #expect(quoteQuery["guests"] == "99")

        let offlineClient = APIClient(baseURL: baseURL) { _ in
            throw URLError(.cannotConnectToHost)
        }
        await #expect(throws: ExploreError.networkUnavailable) {
            _ = try await offlineClient.searchPublicListings()
        }

        let cancelledClient = APIClient(baseURL: baseURL) { _ in
            throw URLError(.cancelled)
        }
        await #expect(throws: CancellationError.self) {
            _ = try await cancelledClient.searchPublicListings()
        }

        await #expect(throws: ExploreError.invalidResponse) {
            _ = try await client.fetchPublicListingDetail(id: "../etc/passwd")
        }
    }

    @Test("RemoteExploreRepository resolves relative media URLs safely")
    func remoteExploreRepositoryResolvesMediaURLs() throws {
        let baseURL = try makeExploreBaseURL()
        let repository = RemoteExploreRepository(apiClient: APIClient(baseURL: baseURL))

        #expect(
            repository.resolveMediaURL(path: "/uploads/listings/cover.jpg")?.absoluteString
                == "http://127.0.0.1:23313/uploads/listings/cover.jpg"
        )
        #expect(repository.resolveMediaURL(path: nil) == nil)
        #expect(repository.resolveMediaURL(path: "https://evil.example/a.jpg") == nil)
    }
}

// MARK: - StayQuoteCalculator & Formatter Tests

@Suite("StayQuoteCalculator and USD formatting")
struct StayQuoteCalculatorTests {
    @Test("diffNights computes half-open UTC nights including leap years")
    func diffNightsComputesUtcNights() {
        #expect(StayQuoteCalculator.diffNights(checkIn: "2027-06-10", checkOut: "2027-06-11") == 1)
        #expect(StayQuoteCalculator.diffNights(checkIn: "2027-06-10", checkOut: "2027-06-13") == 3)
        #expect(StayQuoteCalculator.diffNights(checkIn: "2028-02-28", checkOut: "2028-03-01") == 2)
        #expect(StayQuoteCalculator.diffNights(checkIn: "2027-02-28", checkOut: "2027-03-01") == 1)
        #expect(
            StayQuoteCalculator.diffNights(checkIn: "2027-06-10", checkOut: "2027-06-10") == nil
        )
        #expect(
            StayQuoteCalculator.diffNights(checkIn: "2027-06-13", checkOut: "2027-06-10") == nil
        )
        #expect(
            StayQuoteCalculator.diffNights(checkIn: "2027-02-29", checkOut: "2027-03-01") == nil
        )
    }

    @Test("calculateQuote uses exact integer cents math and matches USD formatters")
    func calculateQuoteAndFormatUsdCents() throws {
        let twoNightQuote = try #require(
            StayQuoteCalculator.calculateQuote(
                nightlyPriceCents: 12_000,
                cleaningFeeCents: 2_500,
                nights: 2
            )
        )
        #expect(twoNightQuote.subtotalCents == 24_000)
        #expect(twoNightQuote.totalPriceCents == 26_500)
        #expect(formatUsdCents(12_000) == "$120")
        #expect(formatNightlyRate(12_000) == "$120 / night")
        #expect(formatUsdCents(twoNightQuote.subtotalCents) == "$240")
        #expect(formatUsdCents(twoNightQuote.totalPriceCents) == "$265")

        let zeroCleaning = try #require(
            StayQuoteCalculator.calculateQuote(
                nightlyPriceCents: 12_050,
                cleaningFeeCents: 0,
                nights: 3
            )
        )
        #expect(zeroCleaning.subtotalCents == 36_150)
        #expect(zeroCleaning.totalPriceCents == 36_150)
        #expect(formatUsdCents(zeroCleaning.totalPriceCents) == "$361.50")

        #expect(
            StayQuoteCalculator.calculateQuote(
                nightlyPriceCents: 0,
                cleaningFeeCents: 0,
                nights: 2
            ) == nil
        )
        #expect(
            StayQuoteCalculator.calculateQuote(
                nightlyPriceCents: 10_000,
                cleaningFeeCents: -1,
                nights: 2
            ) == nil
        )
        #expect(
            StayQuoteCalculator.calculateQuote(
                nightlyPriceCents: 10_000,
                cleaningFeeCents: 0,
                nights: 0
            ) == nil
        )
        #expect(
            StayQuoteCalculator.calculateQuote(
                nightlyPriceCents: Int.max,
                cleaningFeeCents: 0,
                nights: 2
            ) == nil
        )
    }

    @Test("publicCalendarGridCells builds aligned grid and marks unavailable dates")
    func publicCalendarGridCellsBuildsAlignedGrid() {
        let cells = StayQuoteCalculator.publicCalendarGridCells(
            month: "2027-06",
            unavailableDates: ["2027-06-10", "2027-06-11", "2027-07-01"]
        )
        // June 2027 starts on Tuesday (2 leading blanks), has 30 days, and 3 trailing blanks = 35.
        #expect(cells.count == 35)
        #expect(cells.count.isMultiple(of: 7))
        #expect(cells[0].day == nil)
        #expect(cells[1].day == nil)
        #expect(cells[2].day?.date == "2027-06-01")
        #expect(cells[2].day?.isUnavailable == false)

        let june10 = cells.compactMap(\.day).first { $0.date == "2027-06-10" }
        let june12 = cells.compactMap(\.day).first { $0.date == "2027-06-12" }
        #expect(june10?.isUnavailable == true)
        #expect(june10?.displayLabel == "Unavailable")
        #expect(june12?.isUnavailable == false)
        #expect(june12?.displayLabel == "Available")

        #expect(
            StayQuoteCalculator.publicCalendarGridCells(
                month: "2027-13",
                unavailableDates: []
            ).isEmpty
        )
    }

    @Test("ListingSearchQuery counts active filters accurately")
    func listingSearchQueryCountsActiveFilters() {
        let empty = ListingSearchQuery()
        #expect(empty.activeFilterCount == 0)
        #expect(empty.hasActiveFilters == false)

        let active = ListingSearchQuery(
            query: "Austin",
            checkIn: "2027-06-10",
            checkOut: "2027-06-12",
            guests: 2,
            minPriceCents: 8_000,
            maxPriceCents: 20_000,
            propertyType: .house,
            amenities: [.wifi, .pool, .wifi],
            sort: .ratingDesc
        )
        // 1 (query) + 1 (dates) + 1 (guests) + 1 (price range) + 1 (propertyType) + 2 (amenities).
        #expect(active.activeFilterCount == 7)
        #expect(active.hasActiveFilters == true)
    }
}

// MARK: - SearchViewModel Tests

@Suite("SearchViewModel")
@MainActor
struct SearchViewModelTests {
    @Test("loadInitialIfNeeded fetches once and resolves cover photo URL")
    func loadInitialIfNeededFetchesOnce() async throws {
        let baseURL = try makeExploreBaseURL()
        let repository = FakeExploreRepository(baseURL: baseURL)
        let stay = makeSamplePublicListingSummary()
        await repository.enqueueSearch(.success([stay]))

        let viewModel = SearchViewModel(repository: repository)
        await viewModel.loadInitialIfNeeded()
        await viewModel.loadInitialIfNeeded()

        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.listings == [stay])
        #expect(viewModel.isLoading == false)
        #expect(await repository.searchCalls.count == 1)
        #expect(
            viewModel.resolvePhotoURL(for: stay)?.absoluteString
                == "http://127.0.0.1:23313/uploads/listings/cover.jpg"
        )
    }

    @Test("applySearch sends combined filters and sort, and clearFilters resets all inputs")
    func applySearchAndClearFilters() async throws {
        let baseURL = try makeExploreBaseURL()
        let repository = FakeExploreRepository(baseURL: baseURL)
        let filteredStay = makeSamplePublicListingSummary(title: "Filtered Mission Stay")
        let allStays = [
            filteredStay,
            makeSamplePublicListingSummary(
                id: "44444444-4444-4444-8444-444444444444",
                title: "Marina Studio"
            ),
        ]
        await repository.enqueueSearch(.success([filteredStay]))
        await repository.enqueueSearch(.success(allStays))

        let viewModel = SearchViewModel(repository: repository)
        viewModel.queryText = "  Mission "
        viewModel.checkInInput = "2027-06-10"
        viewModel.checkOutInput = "2027-06-13"
        viewModel.guestsCount = 3
        viewModel.minPriceInput = "100"
        viewModel.maxPriceInput = "250.50"
        viewModel.selectedPropertyType = .apartment
        viewModel.toggleAmenity(.kitchen)
        viewModel.toggleAmenity(.wifi)
        viewModel.toggleAmenity(.pool)
        viewModel.toggleAmenity(.pool)
        viewModel.sort = .priceAsc

        await viewModel.applySearch()

        #expect(viewModel.listings == [filteredStay])
        #expect(viewModel.validationError == nil)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.appliedQuery.query == "Mission")
        #expect(viewModel.appliedQuery.minPriceCents == 10_000)
        #expect(viewModel.appliedQuery.maxPriceCents == 25_050)
        #expect(viewModel.appliedQuery.amenities == [.wifi, .kitchen])
        #expect(viewModel.appliedQuery.sort == .priceAsc)

        let callsAfterFilter = await repository.searchCalls
        #expect(callsAfterFilter.count == 1)
        #expect(callsAfterFilter[0] == viewModel.appliedQuery)

        await viewModel.clearFilters()

        #expect(viewModel.queryText.isEmpty)
        #expect(viewModel.checkInInput.isEmpty)
        #expect(viewModel.checkOutInput.isEmpty)
        #expect(viewModel.guestsCount == nil)
        #expect(viewModel.minPriceInput.isEmpty)
        #expect(viewModel.maxPriceInput.isEmpty)
        #expect(viewModel.selectedPropertyType == nil)
        #expect(viewModel.selectedAmenities.isEmpty)
        #expect(viewModel.sort == .newest)
        #expect(viewModel.listings.count == 2)
        #expect(await repository.searchCalls.last == ListingSearchQuery())
    }

    @Test("applySearch validates date pairs, price bounds, and guest counts before calling API")
    func applySearchValidatesInputsLocally() async throws {
        let baseURL = try makeExploreBaseURL()
        let repository = FakeExploreRepository(baseURL: baseURL)
        let viewModel = SearchViewModel(repository: repository)

        viewModel.checkInInput = "2027-06-10"
        await viewModel.applySearch()
        #expect(viewModel.validationError == "Enter both check-in and check-out dates.")

        viewModel.checkOutInput = "2027-06-10"
        await viewModel.applySearch()
        #expect(viewModel.validationError == "Check-out date must be after check-in date.")

        viewModel.checkOutInput = "2028-06-15"
        await viewModel.applySearch()
        #expect(viewModel.validationError == "Stay length cannot exceed 365 nights.")

        viewModel.checkInInput = ""
        viewModel.checkOutInput = ""
        viewModel.minPriceInput = "200"
        viewModel.maxPriceInput = "100"
        await viewModel.applySearch()
        #expect(viewModel.validationError == "Minimum price cannot exceed maximum price.")

        viewModel.minPriceInput = "abc"
        viewModel.maxPriceInput = ""
        await viewModel.applySearch()
        #expect(viewModel.validationError?.contains("valid minimum USD price") == true)

        viewModel.minPriceInput = ""
        viewModel.guestsCount = 0
        await viewModel.applySearch()
        #expect(viewModel.validationError == "Guests must be between 1 and 50.")

        #expect(await repository.searchCalls.isEmpty)
    }

    @Test("network error preserves loaded listings and retryLastAction recovers")
    func networkErrorAndRetry() async throws {
        let baseURL = try makeExploreBaseURL()
        let repository = FakeExploreRepository(baseURL: baseURL)
        let initialStay = makeSamplePublicListingSummary(title: "Initial Stay")
        let retriedStay = makeSamplePublicListingSummary(title: "Retried Austin Stay")

        await repository.enqueueSearch(.success([initialStay]))
        await repository.enqueueSearch(.failure(ExploreError.networkUnavailable))
        await repository.enqueueSearch(.success([retriedStay]))

        let viewModel = SearchViewModel(repository: repository)
        await viewModel.loadInitialIfNeeded()
        #expect(viewModel.listings == [initialStay])

        viewModel.queryText = "Austin"
        await viewModel.applySearch()

        #expect(viewModel.listings == [initialStay])
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.bannerError == ExploreError.networkUnavailable.userMessage)
        #expect(viewModel.canRetry == true)

        await viewModel.retryLastAction()

        #expect(viewModel.listings == [retriedStay])
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)
        #expect(await repository.searchCalls.last?.query == "Austin")
    }

    @Test("out-of-order search responses do not overwrite newer results")
    func outOfOrderResponsesAreIgnored() async throws {
        let baseURL = try makeExploreBaseURL()
        let repository = FakeExploreRepository(baseURL: baseURL)
        let gate = OutOfOrderGate()
        let staleStay = makeSamplePublicListingSummary(title: "Stale Slow Stay")
        let freshStay = makeSamplePublicListingSummary(
            id: "55555555-5555-4555-8555-555555555555",
            title: "Fresh Fast Stay"
        )

        await repository.setSearchHandler { query in
            if query.query == "Slow" {
                await gate.markFirstStartedAndWaitForRelease()
                return [staleStay]
            }
            return [freshStay]
        }

        let viewModel = SearchViewModel(repository: repository)
        viewModel.queryText = "Slow"
        let slowTask = Task {
            await viewModel.applySearch()
        }

        await gate.waitUntilFirstStarts()

        viewModel.queryText = "Fast"
        await viewModel.applySearch()
        #expect(viewModel.listings == [freshStay])
        #expect(viewModel.isLoading == false)

        await gate.releaseFirst()
        await slowTask.value

        #expect(viewModel.listings == [freshStay])
        #expect(viewModel.appliedQuery.query == "Fast")
        #expect(viewModel.isLoading == false)
    }

    @Test("cancellation does not surface an error or enable retry")
    func cancellationClearsRetryWithoutError() async throws {
        let baseURL = try makeExploreBaseURL()
        let repository = FakeExploreRepository(baseURL: baseURL)
        await repository.enqueueSearch(.failure(CancellationError()))

        let viewModel = SearchViewModel(repository: repository)
        await viewModel.applySearch()

        #expect(viewModel.bannerError == nil)
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.canRetry == false)
        #expect(viewModel.isLoading == false)
    }
}

// MARK: - ListingDetailViewModel Tests

@Suite("ListingDetailViewModel")
@MainActor
struct ListingDetailViewModelTests {
    @Test("loads listing detail, calendar cells, and resolves photo and avatar URLs")
    func loadsListingDetailAndMediaURLs() async throws {
        let baseURL = try makeExploreBaseURL()
        let repository = FakeExploreRepository(baseURL: baseURL)
        let detail = makeSamplePublicListingDetail()
        await repository.enqueueDetail(
            .success(
                PublicListingDetailResponse(
                    listing: detail,
                    calendar: PublicListingCalendarMonth(
                        month: "2027-06",
                        unavailableDates: ["2027-06-10", "2027-06-11"]
                    )
                )
            )
        )

        let viewModel = ListingDetailViewModel(
            listingID: sampleExploreListingID,
            repository: repository,
            initialMonth: "2027-06"
        )
        await viewModel.loadInitialIfNeeded()

        #expect(viewModel.hasLoadedDetail == true)
        #expect(viewModel.listing?.title == "Sunny Mission Loft")
        #expect(viewModel.currentMonth == "2027-06")
        #expect(viewModel.monthTitle == "June 2027")
        #expect(viewModel.unavailableDates == ["2027-06-10", "2027-06-11"])
        #expect(viewModel.calendarGridCells.count == 35)
        #expect(
            viewModel.resolveHostAvatarURL()?.absoluteString
                == "http://127.0.0.1:23313/uploads/avatars/jordan.jpg"
        )
        let coverPhoto = try #require(viewModel.listing?.coverPhoto)
        #expect(
            viewModel.resolvePhotoURL(for: coverPhoto)?.absoluteString
                == "http://127.0.0.1:23313/uploads/listings/cover.jpg"
        )
        #expect(await repository.quoteCalls.isEmpty)
    }

    @Test("month switch failure keeps currentMonth synced and retryDetail loads target month")
    func monthSwitchFailureKeepsMonthSyncedAndRetriesTargetMonth() async throws {
        let baseURL = try makeExploreBaseURL()
        let repository = FakeExploreRepository(baseURL: baseURL)
        let detail = makeSamplePublicListingDetail()

        await repository.enqueueDetail(
            .success(
                PublicListingDetailResponse(
                    listing: detail,
                    calendar: PublicListingCalendarMonth(
                        month: "2027-06",
                        unavailableDates: ["2027-06-10"]
                    )
                )
            )
        )
        await repository.enqueueDetail(.failure(ExploreError.networkUnavailable))
        await repository.enqueueDetail(
            .success(
                PublicListingDetailResponse(
                    listing: detail,
                    calendar: PublicListingCalendarMonth(
                        month: "2027-07",
                        unavailableDates: ["2027-07-04"]
                    )
                )
            )
        )

        let viewModel = ListingDetailViewModel(
            listingID: sampleExploreListingID,
            repository: repository,
            initialMonth: "2027-06"
        )
        await viewModel.loadDetail()
        #expect(viewModel.currentMonth == "2027-06")
        #expect(viewModel.unavailableDates == ["2027-06-10"])

        await viewModel.goToNextMonth()
        // currentMonth must remain 2027-06 while unavailableDates still belong to June 2027.
        #expect(viewModel.currentMonth == "2027-06")
        #expect(viewModel.unavailableDates == ["2027-06-10"])
        #expect(viewModel.isDetailNetworkError == true)
        #expect(viewModel.detailError == ExploreError.networkUnavailable.userMessage)
        #expect(viewModel.canRetryDetail == true)

        await viewModel.retryDetail()
        #expect(viewModel.currentMonth == "2027-07")
        #expect(viewModel.unavailableDates == ["2027-07-04"])
        #expect(viewModel.detailError == nil)
        #expect(viewModel.isDetailNetworkError == false)

        let detailCalls = await repository.detailCalls
        #expect(detailCalls.map(\.month) == ["2027-06", "2027-07", "2027-07"])
    }

    @Test("404 detail response sets isNotFound and disables retry")
    func notFoundSetsIsNotFound() async throws {
        let baseURL = try makeExploreBaseURL()
        let repository = FakeExploreRepository(baseURL: baseURL)
        await repository.enqueueDetail(.failure(ExploreError.notFound))

        let viewModel = ListingDetailViewModel(
            listingID: sampleExploreListingID,
            repository: repository,
            initialMonth: "2027-06"
        )
        await viewModel.loadDetail()

        #expect(viewModel.isNotFound == true)
        #expect(viewModel.listing == nil)
        #expect(viewModel.detailError == ExploreError.notFound.userMessage)
        #expect(viewModel.canRetryDetail == false)
    }

    @Test("loadQuote handles available quote, constrained reasons, local validation, and retry")
    func quoteLifecycleAndValidation() async throws {
        let baseURL = try makeExploreBaseURL()
        let repository = FakeExploreRepository(baseURL: baseURL)
        let detail = makeSamplePublicListingDetail()

        let availableQuote = ListingQuote(
            listingID: sampleExploreListingID,
            checkIn: "2027-06-15",
            checkOut: "2027-06-18",
            guests: 2,
            nights: 3,
            nightlyPriceCents: 12_000,
            subtotalCents: 36_000,
            cleaningFeeCents: 2_500,
            totalPriceCents: 38_500,
            available: true,
            unavailableDates: [],
            reasons: []
        )
        let constrainedQuote = ListingQuote(
            listingID: sampleExploreListingID,
            checkIn: "2027-06-10",
            checkOut: "2027-06-11",
            guests: 6,
            nights: 1,
            nightlyPriceCents: 12_000,
            subtotalCents: 12_000,
            cleaningFeeCents: 2_500,
            totalPriceCents: 14_500,
            available: false,
            unavailableDates: ["2027-06-10"],
            reasons: [
                QuoteValidationReason(
                    code: .datesUnavailable,
                    message: "Selected dates include unavailable nights."
                ),
                QuoteValidationReason(
                    code: .belowMinNights,
                    message: "Minimum stay is 2 nights."
                ),
                QuoteValidationReason(
                    code: .exceedsMaxGuests,
                    message: "Maximum guests allowed is 4."
                ),
            ]
        )

        await repository.enqueueDetail(
            .success(
                PublicListingDetailResponse(
                    listing: detail,
                    calendar: PublicListingCalendarMonth(
                        month: "2027-06",
                        unavailableDates: ["2027-06-10"]
                    )
                )
            )
        )
        await repository.enqueueQuote(.success(availableQuote))
        await repository.enqueueQuote(.failure(ExploreError.networkUnavailable))
        await repository.enqueueQuote(.success(constrainedQuote))

        let viewModel = ListingDetailViewModel(
            listingID: sampleExploreListingID,
            repository: repository,
            initialCheckIn: "2027-06-15",
            initialCheckOut: "2027-06-18",
            initialGuests: 2
        )
        // Infers June 2027 from initialCheckIn and loads both detail and quote.
        #expect(viewModel.currentMonth == "2027-06")
        await viewModel.loadInitialIfNeeded()

        #expect(viewModel.quote == availableQuote)
        #expect(viewModel.quote?.available == true)
        #expect(viewModel.quote?.totalPriceCents == 38_500)

        // Local validation blocks invalid stay dates without hitting repository.
        viewModel.checkInInput = "2027-06-18"
        viewModel.checkOutInput = "2027-06-15"
        await viewModel.loadQuote()
        #expect(viewModel.quoteValidationError == "Check-out date must be after check-in date.")
        #expect(viewModel.quote == nil)
        #expect(await repository.quoteCalls.count == 1)

        // Network failure clears stale quote and enables Retry; Retry returns constrained reasons.
        viewModel.checkInInput = "2027-06-10"
        viewModel.checkOutInput = "2027-06-11"
        viewModel.guestsCount = 6
        await viewModel.loadQuote()
        #expect(viewModel.quote == nil)
        #expect(viewModel.isQuoteNetworkError == true)
        #expect(viewModel.canRetryQuote == true)

        await viewModel.retryQuote()
        #expect(viewModel.quote == constrainedQuote)
        #expect(viewModel.quote?.available == false)
        #expect(viewModel.quote?.reasons.count == 3)
        #expect(viewModel.quoteError == nil)
        #expect(viewModel.isQuoteNetworkError == false)
    }

    @Test("cancellation on detail or quote does not surface an error or enable retry")
    func cancellationClearsDetailAndQuoteRetryState() async throws {
        let baseURL = try makeExploreBaseURL()
        let repository = FakeExploreRepository(baseURL: baseURL)
        await repository.enqueueDetail(.failure(CancellationError()))
        await repository.enqueueQuote(.failure(CancellationError()))

        let viewModel = ListingDetailViewModel(
            listingID: sampleExploreListingID,
            repository: repository,
            initialMonth: "2027-06",
            initialCheckIn: "2027-06-15",
            initialCheckOut: "2027-06-18",
            initialGuests: 2
        )

        await viewModel.loadDetail()
        #expect(viewModel.detailError == nil)
        #expect(viewModel.canRetryDetail == false)
        #expect(viewModel.isLoadingDetail == false)

        await viewModel.loadQuote()
        #expect(viewModel.quoteError == nil)
        #expect(viewModel.canRetryQuote == false)
        #expect(viewModel.isLoadingQuote == false)
    }
}
