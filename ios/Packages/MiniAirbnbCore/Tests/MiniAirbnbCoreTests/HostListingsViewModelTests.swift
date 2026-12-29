import Foundation
import MiniAirbnbCore
import Testing

private let sampleListingID = "11111111-1111-4111-8111-111111111111"
private let sampleHostID = "22222222-2222-4222-8222-222222222222"
private let samplePhoto1ID = "33333333-3333-4333-8333-333333333331"
private let samplePhoto2ID = "33333333-3333-4333-8333-333333333332"
private let samplePhotoBytes = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])

private func makeSamplePhoto(
    id: String = samplePhoto1ID,
    listingID: String = sampleListingID,
    url: String = "/uploads/listings/33333333-3333-4333-8333-333333333331.png",
    sortOrder: Int = 0
) -> ListingPhoto {
    ListingPhoto(
        id: id,
        listingID: listingID,
        url: url,
        sortOrder: sortOrder,
        createdAt: "2026-12-30T06:00:00.000Z"
    )
}

private func makeSampleHostListing(
    id: String = sampleListingID,
    title: String = "Sunny Mission Loft",
    description: String = "Bright loft near cafes and transit.",
    propertyType: PropertyType = .apartment,
    city: String = "San Francisco",
    neighborhood: String = "Mission District",
    fullAddress: String = "123 Valencia St, Apt 4B",
    checkInInstructions: String? = "Keypad code 4821",
    houseRules: String? = "No smoking indoors",
    maxGuests: Int = 4,
    bedrooms: Int = 2,
    beds: Int = 2,
    bathrooms: Double = 1.5,
    amenities: [ListingAmenity] = [.wifi, .kitchen, .selfCheckin],
    nightlyPriceCents: Int = 18_500,
    cleaningFeeCents: Int = 3_500,
    minNights: Int = 2,
    cancellationPolicy: CancellationPolicy = .moderate,
    status: ListingStatus = .draft,
    avgRating: Double? = nil,
    reviewCount: Int = 0,
    photos: [ListingPhoto] = []
) -> HostListing {
    HostListing(
        id: id,
        hostID: sampleHostID,
        title: title,
        description: description,
        propertyType: propertyType,
        city: city,
        neighborhood: neighborhood,
        fullAddress: fullAddress,
        checkInInstructions: checkInInstructions,
        houseRules: houseRules,
        maxGuests: maxGuests,
        bedrooms: bedrooms,
        beds: beds,
        bathrooms: bathrooms,
        amenities: amenities,
        nightlyPriceCents: nightlyPriceCents,
        cleaningFeeCents: cleaningFeeCents,
        minNights: minNights,
        cancellationPolicy: cancellationPolicy,
        status: status,
        avgRating: avgRating,
        reviewCount: reviewCount,
        photos: photos,
        createdAt: "2026-12-30T06:00:00.000Z",
        updatedAt: "2026-12-30T06:05:00.000Z"
    )
}

private let sampleHostListingJSON = """
    {
      "id": "11111111-1111-4111-8111-111111111111",
      "host_id": "22222222-2222-4222-8222-222222222222",
      "title": "Sunny Mission Loft",
      "description": "Bright loft near cafes and transit.",
      "property_type": "apartment",
      "city": "San Francisco",
      "neighborhood": "Mission District",
      "full_address": "123 Valencia St, Apt 4B",
      "check_in_instructions": "Keypad code 4821",
      "house_rules": "No smoking indoors",
      "max_guests": 4,
      "bedrooms": 2,
      "beds": 2,
      "bathrooms": 1.5,
      "amenities": ["wifi", "kitchen", "self_checkin"],
      "nightly_price_cents": 18500,
      "cleaning_fee_cents": 3500,
      "min_nights": 2,
      "cancellation_policy": "moderate",
      "status": "published",
      "avg_rating": 4.85,
      "review_count": 12,
      "photos": [
        {
          "id": "33333333-3333-4333-8333-333333333331",
          "listing_id": "11111111-1111-4111-8111-111111111111",
          "url": "/uploads/listings/33333333-3333-4333-8333-333333333331.png",
          "sort_order": 0,
          "created_at": "2026-12-30T06:00:00.000Z"
        }
      ],
      "created_at": "2026-12-30T06:00:00.000Z",
      "updated_at": "2026-12-30T06:05:00.000Z"
    }
    """

private let samplePublicListingJSON = """
    {
      "id": "11111111-1111-4111-8111-111111111111",
      "host_id": "22222222-2222-4222-8222-222222222222",
      "title": "Sunny Mission Loft",
      "description": "Bright loft near cafes and transit.",
      "property_type": "private_room",
      "city": "San Francisco",
      "neighborhood": "Mission District",
      "house_rules": null,
      "max_guests": 2,
      "bedrooms": 1,
      "beds": 1,
      "bathrooms": 1.0,
      "amenities": ["wifi", "pet_friendly"],
      "nightly_price_cents": 12000,
      "cleaning_fee_cents": 0,
      "min_nights": 1,
      "cancellation_policy": "flexible",
      "status": "published",
      "avg_rating": null,
      "review_count": 0,
      "photos": [
        {
          "id": "33333333-3333-4333-8333-333333333331",
          "listing_id": "11111111-1111-4111-8111-111111111111",
          "url": "/uploads/listings/33333333-3333-4333-8333-333333333331.png",
          "sort_order": 0,
          "created_at": "2026-12-30T06:00:00.000Z"
        }
      ],
      "created_at": "2026-12-30T06:00:00.000Z",
      "updated_at": "2026-12-30T06:05:00.000Z"
    }
    """

private func makeListingHTTPResponse(url: URL, statusCode: Int) throws -> HTTPURLResponse {
    try #require(
        HTTPURLResponse(
            url: url,
            statusCode: statusCode,
            httpVersion: nil,
            headerFields: ["Content-Type": "application/json"]
        )
    )
}

private actor FakeListingRepository: ListingRepository {
    nonisolated let apiBaseURL: URL

    var hostListingsResponses: [Result<[HostListing], Error>] = []
    var fetchListingResponses: [Result<HostListing, Error>] = []
    var createResponses: [Result<HostListing, Error>] = []
    var updateResponses: [Result<HostListing, Error>] = []
    var statusResponses: [Result<HostListing, Error>] = []
    var uploadPhotoResponses: [Result<ListingPhotoCreatedResponse, Error>] = []
    var reorderResponses: [Result<HostListing, Error>] = []
    var coverResponses: [Result<HostListing, Error>] = []
    var deletePhotoResponses: [Result<HostListing, Error>] = []
    var publicListingsResponses: [Result<[PublicListingSummary], Error>] = []

    private(set) var fetchHostListingsCount = 0
    private(set) var createCount = 0
    private(set) var updateCount = 0
    private(set) var statusUpdateCount = 0
    private(set) var uploadPhotoCount = 0
    private(set) var reorderCount = 0
    private(set) var coverCount = 0
    private(set) var deletePhotoCount = 0
    private(set) var lastCreatedPayload: CreateHostListingPayload?
    private(set) var lastUpdatedPayload: UpdateHostListingPayload?
    private(set) var lastStatusRequest: (id: String, status: HostMutableListingStatus)?
    private(set) var lastReorderedPhotoIDs: [String]?
    private(set) var lastCoverPhotoID: String?
    private(set) var lastDeletedPhotoID: String?

    private var listGate: CheckedContinuation<Void, Never>?
    private var suspendNextList = false
    private var listResumed = false

    init(apiBaseURL: URL) {
        self.apiBaseURL = apiBaseURL
    }

    nonisolated func resolvePhotoURL(path: String?) -> URL? {
        guard let path else {
            return nil
        }
        return APIClient(baseURL: apiBaseURL).resolveMediaURL(path: path)
    }

    func suspendNextListCall() {
        suspendNextList = true
        listResumed = false
    }

    func resumeSuspendedList() {
        listResumed = true
        listGate?.resume()
        listGate = nil
    }

    func setHostListingsResponses(_ responses: [Result<[HostListing], Error>]) {
        hostListingsResponses = responses
    }

    func setFetchListingResponses(_ responses: [Result<HostListing, Error>]) {
        fetchListingResponses = responses
    }

    func setCreateResponses(_ responses: [Result<HostListing, Error>]) {
        createResponses = responses
    }

    func setUpdateResponses(_ responses: [Result<HostListing, Error>]) {
        updateResponses = responses
    }

    func setStatusResponses(_ responses: [Result<HostListing, Error>]) {
        statusResponses = responses
    }

    func setUploadPhotoResponses(_ responses: [Result<ListingPhotoCreatedResponse, Error>]) {
        uploadPhotoResponses = responses
    }

    func setReorderResponses(_ responses: [Result<HostListing, Error>]) {
        reorderResponses = responses
    }

    func setCoverResponses(_ responses: [Result<HostListing, Error>]) {
        coverResponses = responses
    }

    func setDeletePhotoResponses(_ responses: [Result<HostListing, Error>]) {
        deletePhotoResponses = responses
    }

    func fetchHostListings() async throws -> [HostListing] {
        fetchHostListingsCount += 1
        if suspendNextList {
            suspendNextList = false
            if !listResumed {
                await withCheckedContinuation { continuation in
                    listGate = continuation
                }
            }
        }
        guard !hostListingsResponses.isEmpty else {
            throw ListingError.networkUnavailable
        }
        return try hostListingsResponses.removeFirst().get()
    }

    func fetchHostListing(id: String) async throws -> HostListing {
        guard !fetchListingResponses.isEmpty else {
            throw ListingError.networkUnavailable
        }
        return try fetchListingResponses.removeFirst().get()
    }

    func createHostListing(_ payload: CreateHostListingPayload) async throws -> HostListing {
        createCount += 1
        lastCreatedPayload = payload
        guard !createResponses.isEmpty else {
            throw ListingError.networkUnavailable
        }
        return try createResponses.removeFirst().get()
    }

    func updateHostListing(
        id: String,
        payload: UpdateHostListingPayload
    ) async throws -> HostListing {
        updateCount += 1
        lastUpdatedPayload = payload
        guard !updateResponses.isEmpty else {
            throw ListingError.networkUnavailable
        }
        return try updateResponses.removeFirst().get()
    }

    func updateHostListingStatus(
        id: String,
        status: HostMutableListingStatus
    ) async throws -> HostListing {
        statusUpdateCount += 1
        lastStatusRequest = (id: id, status: status)
        guard !statusResponses.isEmpty else {
            throw ListingError.networkUnavailable
        }
        return try statusResponses.removeFirst().get()
    }

    func uploadListingPhoto(
        listingID: String,
        photo: ListingPhotoUploadData
    ) async throws -> ListingPhotoCreatedResponse {
        uploadPhotoCount += 1
        guard !uploadPhotoResponses.isEmpty else {
            throw ListingError.networkUnavailable
        }
        return try uploadPhotoResponses.removeFirst().get()
    }

    func reorderListingPhotos(
        listingID: String,
        photoIDs: [String]
    ) async throws -> HostListing {
        reorderCount += 1
        lastReorderedPhotoIDs = photoIDs
        guard !reorderResponses.isEmpty else {
            throw ListingError.networkUnavailable
        }
        return try reorderResponses.removeFirst().get()
    }

    func setListingCoverPhoto(listingID: String, photoID: String) async throws -> HostListing {
        coverCount += 1
        lastCoverPhotoID = photoID
        guard !coverResponses.isEmpty else {
            throw ListingError.networkUnavailable
        }
        return try coverResponses.removeFirst().get()
    }

    func deleteListingPhoto(listingID: String, photoID: String) async throws -> HostListing {
        deletePhotoCount += 1
        lastDeletedPhotoID = photoID
        guard !deletePhotoResponses.isEmpty else {
            throw ListingError.networkUnavailable
        }
        return try deletePhotoResponses.removeFirst().get()
    }

    func fetchPublicListings() async throws -> [PublicListingSummary] {
        guard !publicListingsResponses.isEmpty else {
            throw ListingError.networkUnavailable
        }
        return try publicListingsResponses.removeFirst().get()
    }
}

// MARK: - DTO, Validation & APIClient Tests

@Suite("ListingModels & APIClient Listings")
struct ListingModelsAndAPIClientTests {
    @Test("Decodes HostListing, PublicListingSummary, and ListingPhoto matching OpenAPI contract")
    func decodesOpenAPIListingDTOs() throws {
        let hostListing = try JSONDecoder().decode(
            HostListing.self,
            from: Data(sampleHostListingJSON.utf8)
        )
        #expect(hostListing.id == sampleListingID)
        #expect(hostListing.hostID == sampleHostID)
        #expect(hostListing.propertyType == .apartment)
        #expect(hostListing.fullAddress == "123 Valencia St, Apt 4B")
        #expect(hostListing.checkInInstructions == "Keypad code 4821")
        #expect(hostListing.houseRules == "No smoking indoors")
        #expect(hostListing.bathrooms == 1.5)
        #expect(hostListing.amenities == [.wifi, .kitchen, .selfCheckin])
        #expect(hostListing.nightlyPriceCents == 18_500)
        #expect(hostListing.cleaningFeeCents == 3_500)
        #expect(hostListing.cancellationPolicy == .moderate)
        #expect(hostListing.status == .published)
        #expect(hostListing.avgRating == 4.85)
        #expect(hostListing.reviewCount == 12)
        #expect(hostListing.photos.count == 1)
        #expect(hostListing.coverPhoto?.sortOrder == 0)

        let publicListing = try JSONDecoder().decode(
            PublicListingSummary.self,
            from: Data(samplePublicListingJSON.utf8)
        )
        #expect(publicListing.id == sampleListingID)
        #expect(publicListing.propertyType == .privateRoom)
        #expect(publicListing.amenities == [.wifi, .petFriendly])
        #expect(publicListing.houseRules == nil)
        #expect(publicListing.avgRating == nil)
        #expect(publicListing.photos.count == 1)

        // PublicListingSummary never encodes private address or check-in instructions.
        let encodedPublic = try JSONEncoder().encode(publicListing)
        let publicJSON = try #require(
            JSONSerialization.jsonObject(with: encodedPublic) as? [String: Any]
        )
        #expect(publicJSON["full_address"] == nil)
        #expect(publicJSON["check_in_instructions"] == nil)
    }

    @Test("UpdateHostListingPayload encodes snake_case and explicit JSON null when clearing fields")
    func encodesUpdateHostListingPayloadWithExplicitNulls() throws {
        let payload = UpdateHostListingPayload(
            title: "Updated Mission Loft",
            description: "Freshly renovated.",
            propertyType: .studio,
            city: "San Francisco",
            neighborhood: "Mission",
            fullAddress: "456 Mission St",
            checkInInstructions: nil,
            houseRules: nil,
            maxGuests: 2,
            bedrooms: 0,
            beds: 1,
            bathrooms: 1.0,
            amenities: [.wifi, .workspace],
            nightlyPriceCents: 14_000,
            cleaningFeeCents: 2_000,
            minNights: 1,
            cancellationPolicy: .strict
        )

        let encoded = try JSONEncoder().encode(payload)
        let jsonObject = try #require(
            JSONSerialization.jsonObject(with: encoded) as? [String: Any]
        )
        #expect(jsonObject["property_type"] as? String == "studio")
        #expect(jsonObject["full_address"] as? String == "456 Mission St")
        #expect(jsonObject["nightly_price_cents"] as? Int == 14_000)
        #expect(jsonObject["cleaning_fee_cents"] as? Int == 2_000)
        #expect(jsonObject["min_nights"] as? Int == 1)
        #expect(jsonObject["cancellation_policy"] as? String == "strict")
        #expect(jsonObject.keys.contains("check_in_instructions"))
        #expect(jsonObject.keys.contains("house_rules"))
        #expect(jsonObject["check_in_instructions"] is NSNull)
        #expect(jsonObject["house_rules"] is NSNull)

        let decoded = try JSONDecoder().decode(UpdateHostListingPayload.self, from: encoded)
        #expect(decoded == payload)
    }

    @Test("parseUsdDollarsToCents parses integer cents without Double drift and rejects bad input")
    func parsesUsdDollarsToCentsStrictly() {
        #expect(ListingValidation.parseUsdDollarsToCents("0") == 0)
        #expect(ListingValidation.parseUsdDollarsToCents("0.00") == 0)
        #expect(ListingValidation.parseUsdDollarsToCents("120") == 12_000)
        #expect(ListingValidation.parseUsdDollarsToCents("120.5") == 12_050)
        #expect(ListingValidation.parseUsdDollarsToCents("120.05") == 12_005)
        #expect(ListingValidation.parseUsdDollarsToCents(" 19.99 ") == 1_999)
        #expect(ListingValidation.parseUsdDollarsToCents("1000000") == 100_000_000)

        #expect(ListingValidation.parseUsdDollarsToCents("") == nil)
        #expect(ListingValidation.parseUsdDollarsToCents("-10") == nil)
        #expect(ListingValidation.parseUsdDollarsToCents("+10") == nil)
        #expect(ListingValidation.parseUsdDollarsToCents("12.345") == nil)
        #expect(ListingValidation.parseUsdDollarsToCents("12.") == nil)
        #expect(ListingValidation.parseUsdDollarsToCents(".50") == nil)
        #expect(ListingValidation.parseUsdDollarsToCents("1,200") == nil)
        #expect(ListingValidation.parseUsdDollarsToCents("abc") == nil)

        #expect(ListingValidation.formatCentsForInput(0) == "0")
        #expect(ListingValidation.formatCentsForInput(12_000) == "120")
        #expect(ListingValidation.formatCentsForInput(12_050) == "120.50")
        #expect(ListingValidation.formatCentsForInput(12_005) == "120.05")
    }

    @Test("resolvePhotoURL resolves relative listing uploads and rejects unsafe paths")
    func resolvesListingPhotoURLsSafely() throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = RemoteListingRepository(
            apiClient: APIClient(baseURL: baseURL),
            tokenStore: InMemoryTokenStore(initialToken: "tok")
        )

        #expect(
            repository.resolvePhotoURL(
                path: "/uploads/listings/33333333-3333-4333-8333-333333333331.png"
            )?.absoluteString
                == "http://127.0.0.1:23313/uploads/listings/33333333-3333-4333-8333-333333333331.png"
        )
        #expect(repository.resolvePhotoURL(path: nil) == nil)
        #expect(repository.resolvePhotoURL(path: "") == nil)
        #expect(repository.resolvePhotoURL(path: "../etc/passwd") == nil)
        #expect(repository.resolvePhotoURL(path: "/uploads/../secret.png") == nil)
        #expect(repository.resolvePhotoURL(path: "https://evil.example/photo.png") == nil)
        #expect(repository.resolvePhotoURL(path: "//evil.example/photo.png") == nil)
    }

    @Test("APIClient listing endpoints send Bearer header, multipart photo, and decode errors")
    func apiClientListingEndpointsMatchContract() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let listingEnvelope = """
            { "listing": \(sampleHostListingJSON) }
            """
        let listEnvelope = """
            { "listings": [\(sampleHostListingJSON)] }
            """
        let photoEnvelope = """
            {
              "listing": \(sampleHostListingJSON),
              "photo": {
                "id": "33333333-3333-4333-8333-333333333331",
                "listing_id": "11111111-1111-4111-8111-111111111111",
                "url": "/uploads/listings/33333333-3333-4333-8333-333333333331.png",
                "sort_order": 0,
                "created_at": "2026-12-30T06:00:00.000Z"
              }
            }
            """
        let publicEnvelope = """
            { "listings": [\(samplePublicListingJSON)] }
            """

        let client = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            #expect(request.httpShouldHandleCookies == false)

            if url.path == "/api/v1/listings" {
                #expect(request.httpMethod == "GET")
                #expect(request.value(forHTTPHeaderField: "Authorization") == nil)
                return (
                    Data(publicEnvelope.utf8),
                    try makeListingHTTPResponse(url: url, statusCode: 200)
                )
            }

            #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer host-token")

            switch (request.httpMethod, url.path) {
            case ("GET", "/api/v1/host/listings"):
                return (
                    Data(listEnvelope.utf8),
                    try makeListingHTTPResponse(url: url, statusCode: 200)
                )

            case ("POST", "/api/v1/host/listings"):
                return (
                    Data(listingEnvelope.utf8),
                    try makeListingHTTPResponse(url: url, statusCode: 201)
                )

            case ("POST", "/api/v1/host/listings/\(sampleListingID)/photos"):
                let contentType = try #require(request.value(forHTTPHeaderField: "Content-Type"))
                #expect(contentType.hasPrefix("multipart/form-data; boundary="))
                let boundary = String(
                    contentType.dropFirst("multipart/form-data; boundary=".count)
                )
                let body = try #require(request.httpBody)
                let bodyText = String(decoding: body, as: UTF8.self)
                #expect(
                    bodyText.contains(
                        "Content-Disposition: form-data; name=\"photo\"; filename=\"loft.png\"\r\n"
                    )
                )
                #expect(bodyText.contains("Content-Type: image/png\r\n\r\n"))
                #expect(body.range(of: samplePhotoBytes) != nil)
                #expect(bodyText.hasSuffix("\r\n--\(boundary)--\r\n"))
                return (
                    Data(photoEnvelope.utf8),
                    try makeListingHTTPResponse(url: url, statusCode: 201)
                )

            case ("PUT", "/api/v1/host/listings/\(sampleListingID)/photos/order"):
                let body = try #require(request.httpBody)
                let object = try #require(
                    JSONSerialization.jsonObject(with: body) as? [String: Any]
                )
                #expect(object["photo_ids"] as? [String] == [samplePhoto2ID, samplePhoto1ID])
                return (
                    Data(listingEnvelope.utf8),
                    try makeListingHTTPResponse(url: url, statusCode: 200)
                )

            case (
                "PATCH",
                "/api/v1/host/listings/\(sampleListingID)/photos/\(samplePhoto2ID)/cover"
            ):
                return (
                    Data(listingEnvelope.utf8),
                    try makeListingHTTPResponse(url: url, statusCode: 200)
                )

            case ("DELETE", "/api/v1/host/listings/\(sampleListingID)/photos/\(samplePhoto2ID)"):
                return (
                    Data(listingEnvelope.utf8),
                    try makeListingHTTPResponse(url: url, statusCode: 200)
                )

            case ("PATCH", "/api/v1/host/listings/\(sampleListingID)/status"):
                let errorBody = """
                    {
                      "error": {
                        "code": "PUBLISH_REQUIREMENTS_NOT_MET",
                        "message": "Listing does not meet publish requirements.",
                        "details": {
                          "missing_fields": ["description", "photos"],
                          "issues": [
                            { "path": "description", "message": "Description is required before publishing." }
                          ]
                        }
                      }
                    }
                    """
                return (
                    Data(errorBody.utf8),
                    try makeListingHTTPResponse(url: url, statusCode: 400)
                )

            default:
                Issue.record("Unexpected request: \(request.httpMethod ?? "") \(url.path)")
                throw ListingError.invalidResponse
            }
        }

        let hostListings = try await client.fetchHostListings(bearerToken: "host-token")
        #expect(hostListings.listings.count == 1)

        let created = try await client.createHostListing(
            CreateHostListingPayload(
                title: "Sunny Mission Loft",
                description: "Bright loft",
                propertyType: .apartment,
                city: "San Francisco",
                neighborhood: "Mission",
                fullAddress: "123 Valencia St",
                checkInInstructions: nil,
                houseRules: nil,
                maxGuests: 2,
                bedrooms: 1,
                beds: 1,
                bathrooms: 1.0,
                amenities: [.wifi],
                nightlyPriceCents: 15_000,
                cleaningFeeCents: 0,
                minNights: 1,
                cancellationPolicy: .flexible
            ),
            bearerToken: "host-token"
        )
        #expect(created.listing.id == sampleListingID)

        let uploaded = try await client.uploadListingPhoto(
            listingID: sampleListingID,
            photo: ListingPhotoUploadData(
                data: samplePhotoBytes,
                filename: "loft.png",
                mimeType: "image/png"
            ),
            bearerToken: "host-token"
        )
        #expect(uploaded.photo.id == samplePhoto1ID)

        _ = try await client.reorderListingPhotos(
            listingID: sampleListingID,
            payload: ReorderListingPhotosPayload(photoIDs: [samplePhoto2ID, samplePhoto1ID]),
            bearerToken: "host-token"
        )
        _ = try await client.setListingCoverPhoto(
            listingID: sampleListingID,
            photoID: samplePhoto2ID,
            bearerToken: "host-token"
        )
        _ = try await client.deleteListingPhoto(
            listingID: sampleListingID,
            photoID: samplePhoto2ID,
            bearerToken: "host-token"
        )

        let publicListings = try await client.fetchPublicListings()
        #expect(publicListings.listings.count == 1)
        #expect(publicListings.listings.first?.propertyType == .privateRoom)

        await #expect(
            throws: ListingError.serverError(
                statusCode: 400,
                code: "PUBLISH_REQUIREMENTS_NOT_MET",
                message: "Listing does not meet publish requirements.",
                fieldErrors: ["description": "Description is required before publishing."],
                missingFields: ["description", "photos"]
            )
        ) {
            _ = try await client.updateHostListingStatus(
                id: sampleListingID,
                payload: UpdateListingStatusPayload(status: .published),
                bearerToken: "host-token"
            )
        }
    }

    @Test("RemoteListingRepository enforces bearer token on host endpoints but not public endpoint")
    func remoteRepositoryAuthBehavior() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let publicEnvelope = """
            { "listings": [\(samplePublicListingJSON)] }
            """
        let client = APIClient(baseURL: baseURL) { request in
            let url = try #require(request.url)
            #expect(url.path == "/api/v1/listings")
            return (
                Data(publicEnvelope.utf8),
                try makeListingHTTPResponse(url: url, statusCode: 200)
            )
        }
        let repository = RemoteListingRepository(
            apiClient: client,
            tokenStore: InMemoryTokenStore(initialToken: nil)
        )

        await #expect(
            throws: ListingError.serverError(
                statusCode: 401,
                code: "UNAUTHORIZED",
                message: "Authentication is required.",
                fieldErrors: [:],
                missingFields: []
            )
        ) {
            _ = try await repository.fetchHostListings()
        }

        let publicListings = try await repository.fetchPublicListings()
        #expect(publicListings.count == 1)
    }
}

// MARK: - HostListingsViewModel Tests

@Suite("HostListingsViewModel")
struct HostListingsViewModelTests {
    @Test("loadListings handles empty state, loaded state, and network retry")
    @MainActor
    func loadsListingsAndRecoversFromNetworkError() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = FakeListingRepository(apiBaseURL: baseURL)
        let coverPhoto = makeSamplePhoto()
        let listing = makeSampleHostListing(status: .published, photos: [coverPhoto])

        await repository.setHostListingsResponses([
            .failure(ListingError.networkUnavailable),
            .success([]),
            .success([listing]),
        ])

        let viewModel = HostListingsViewModel(repository: repository)

        await viewModel.loadListings()
        #expect(viewModel.isNetworkError == true)
        #expect(viewModel.bannerError == ListingError.networkUnavailable.userMessage)
        #expect(viewModel.hasLoaded == false)

        await viewModel.retryLastAction()
        #expect(viewModel.isNetworkError == false)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.hasLoaded == true)
        #expect(viewModel.listings.isEmpty)

        await viewModel.loadListings()
        #expect(viewModel.listings == [listing])
        #expect(
            viewModel.resolveCoverURL(for: listing)?.absoluteString
                == "http://127.0.0.1:23313/uploads/listings/33333333-3333-4333-8333-333333333331.png"
        )
    }

    @Test("upsertListing prevents stale in-flight loadListings from overwriting newer edits")
    @MainActor
    func upsertListingSupersedesStaleLoad() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = FakeListingRepository(apiBaseURL: baseURL)
        let staleListing = makeSampleHostListing(title: "Old Title")
        let freshListing = makeSampleHostListing(title: "Freshly Saved Title")

        await repository.setHostListingsResponses([.success([staleListing])])
        await repository.suspendNextListCall()

        let viewModel = HostListingsViewModel(repository: repository)
        let loadTask = Task {
            await viewModel.loadListings()
        }
        while await repository.fetchHostListingsCount == 0 {
            await Task.yield()
        }

        viewModel.upsertListing(freshListing)
        await repository.resumeSuspendedList()
        await loadTask.value

        #expect(viewModel.listings == [freshListing])
        #expect(viewModel.isLoading == false)
    }

    @Test("Concurrent status updates on distinct listings both apply without dropping each other")
    @MainActor
    func concurrentStatusUpdatesOnDistinctListingsBothApply() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = FakeListingRepository(apiBaseURL: baseURL)
        let listingAID = "11111111-1111-4111-8111-111111111111"
        let listingBID = "11111111-1111-4111-8111-111111111112"
        let listingA = makeSampleHostListing(
            id: listingAID,
            title: "Listing A",
            status: .published,
            photos: [makeSamplePhoto(listingID: listingAID)]
        )
        let listingB = makeSampleHostListing(
            id: listingBID,
            title: "Listing B",
            status: .draft,
            photos: [makeSamplePhoto(listingID: listingBID)]
        )
        let unlistedA = makeSampleHostListing(
            id: listingAID,
            title: "Listing A",
            status: .unlisted,
            photos: [makeSamplePhoto(listingID: listingAID)]
        )
        let publishedB = makeSampleHostListing(
            id: listingBID,
            title: "Listing B",
            status: .published,
            photos: [makeSamplePhoto(listingID: listingBID)]
        )

        await repository.setHostListingsResponses([.success([listingA, listingB])])
        await repository.setStatusResponses([.success(unlistedA), .success(publishedB)])

        let viewModel = HostListingsViewModel(repository: repository)
        await viewModel.loadListings()

        async let firstUpdate: Void = viewModel.updateStatus(listingID: listingAID, to: .unlisted)
        async let secondUpdate: Void = viewModel.updateStatus(listingID: listingBID, to: .published)
        _ = await (firstUpdate, secondUpdate)

        let updatedA = viewModel.listings.first { $0.id == listingAID }
        let updatedB = viewModel.listings.first { $0.id == listingBID }
        #expect(updatedA?.status == .unlisted)
        #expect(updatedB?.status == .published)
        #expect(viewModel.updatingListingIDs.isEmpty)
    }
}

// MARK: - ListingEditorViewModel Tests

@Suite("ListingEditorViewModel")
struct ListingEditorViewModelTests {
    @Test("Creates draft listing with validated fields and integer cents")
    @MainActor
    func createsDraftListing() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = FakeListingRepository(apiBaseURL: baseURL)
        let createdListing = makeSampleHostListing(
            description: "",
            fullAddress: "",
            checkInInstructions: nil,
            houseRules: nil,
            nightlyPriceCents: 0,
            cleaningFeeCents: 0,
            status: .draft,
            photos: []
        )
        await repository.setCreateResponses([.success(createdListing)])

        var syncedListings: [HostListing] = []
        let viewModel = ListingEditorViewModel(
            repository: repository,
            onListingSaved: { syncedListings.append($0) }
        )

        // Invalid input stops before hitting repository.
        viewModel.title = "Hi"
        viewModel.city = ""
        viewModel.neighborhood = ""
        viewModel.nightlyPriceInput = "abc"
        _ = await viewModel.saveListing()
        #expect(viewModel.fieldErrors[ListingFieldKey.title] != nil)
        #expect(viewModel.fieldErrors[ListingFieldKey.city] != nil)
        #expect(viewModel.fieldErrors[ListingFieldKey.neighborhood] != nil)
        #expect(viewModel.fieldErrors[ListingFieldKey.nightlyPriceCents] != nil)
        #expect(await repository.createCount == 0)

        viewModel.title = "  Sunny Mission Loft  "
        viewModel.city = "San Francisco"
        viewModel.neighborhood = "Mission District"
        viewModel.nightlyPriceInput = "0"
        viewModel.cleaningFeeInput = ""
        viewModel.stepBathrooms(by: 0.5)
        viewModel.toggleAmenity(.wifi)
        viewModel.toggleAmenity(.kitchen)

        let saved = await viewModel.saveListing()
        #expect(saved == createdListing)
        #expect(viewModel.listing == createdListing)
        #expect(viewModel.status == .draft)
        #expect(syncedListings == [createdListing])

        let payload = try #require(await repository.lastCreatedPayload)
        #expect(payload.title == "Sunny Mission Loft")
        #expect(payload.bathrooms == 1.5)
        #expect(payload.nightlyPriceCents == 0)
        #expect(payload.cleaningFeeCents == 0)
        #expect(payload.amenities == [.wifi, .kitchen])
    }

    @Test("Blocks publish when missing required fields or photos (client pre-check and server 400)")
    @MainActor
    func enforcesPublishRequirements() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = FakeListingRepository(apiBaseURL: baseURL)

        let incompleteDraft = makeSampleHostListing(
            description: "",
            fullAddress: "",
            nightlyPriceCents: 0,
            status: .draft,
            photos: []
        )
        let editor = ListingEditorViewModel(
            repository: repository,
            initialListing: incompleteDraft
        )

        await editor.changeStatus(to: .published)
        #expect(
            editor.missingPublishFields == [
                ListingFieldKey.description,
                ListingFieldKey.fullAddress,
                ListingFieldKey.nightlyPriceCents,
                ListingFieldKey.photos,
            ]
        )
        #expect(editor.bannerError != nil)
        #expect(await repository.statusUpdateCount == 0)

        // When client snapshot looks complete, server 400 PUBLISH_REQUIREMENTS_NOT_MET still surfaces missing fields.
        let completeDraft = makeSampleHostListing(
            status: .draft,
            photos: [makeSamplePhoto()]
        )
        await repository.setStatusResponses([
            .failure(
                ListingError.serverError(
                    statusCode: 400,
                    code: "PUBLISH_REQUIREMENTS_NOT_MET",
                    message: "At least one photo is required before publishing.",
                    fieldErrors: [:],
                    missingFields: ["photos"]
                )
            )
        ])

        let serverCheckEditor = ListingEditorViewModel(
            repository: repository,
            initialListing: completeDraft
        )
        await serverCheckEditor.changeStatus(to: .published)
        #expect(serverCheckEditor.missingPublishFields == ["photos"])
        #expect(
            serverCheckEditor.bannerError == "At least one photo is required before publishing."
        )
        #expect(await repository.statusUpdateCount == 1)
    }

    @Test("Uploads photos, enforces 15-photo limit, reorders, sets cover, and deletes photo")
    @MainActor
    func managesPhotosAndEnforces15PhotoLimit() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = FakeListingRepository(apiBaseURL: baseURL)

        let photo1 = makeSamplePhoto(
            id: samplePhoto1ID,
            url: "/uploads/listings/photo-1.png",
            sortOrder: 0
        )
        let photo2 = makeSamplePhoto(
            id: samplePhoto2ID,
            url: "/uploads/listings/photo-2.png",
            sortOrder: 1
        )
        let initialDraft = makeSampleHostListing(status: .draft, photos: [photo1])
        let afterUpload = makeSampleHostListing(status: .draft, photos: [photo1, photo2])
        let afterMoveUp = makeSampleHostListing(
            status: .draft,
            photos: [
                makeSamplePhoto(id: samplePhoto2ID, url: photo2.url, sortOrder: 0),
                makeSamplePhoto(id: samplePhoto1ID, url: photo1.url, sortOrder: 1),
            ]
        )
        let afterSetCover = makeSampleHostListing(
            status: .draft,
            photos: [
                makeSamplePhoto(id: samplePhoto1ID, url: photo1.url, sortOrder: 0),
                makeSamplePhoto(id: samplePhoto2ID, url: photo2.url, sortOrder: 1),
            ]
        )
        let afterDelete = makeSampleHostListing(status: .draft, photos: [photo1])

        await repository.setUploadPhotoResponses([
            .success(ListingPhotoCreatedResponse(listing: afterUpload, photo: photo2))
        ])
        await repository.setReorderResponses([.success(afterMoveUp)])
        await repository.setCoverResponses([.success(afterSetCover)])
        await repository.setDeletePhotoResponses([.success(afterDelete)])

        let editor = ListingEditorViewModel(repository: repository, initialListing: initialDraft)
        let uploadData = ListingPhotoUploadData(
            data: samplePhotoBytes,
            filename: "room.png",
            mimeType: "image/png"
        )

        await editor.uploadPhoto(uploadData)
        #expect(editor.photos.count == 2)
        #expect(editor.infoMessage == "Photo uploaded.")

        await editor.movePhoto(id: samplePhoto2ID, direction: .up)
        #expect(await repository.lastReorderedPhotoIDs == [samplePhoto2ID, samplePhoto1ID])
        #expect(editor.photos.first?.id == samplePhoto2ID)

        await editor.setCoverPhoto(id: samplePhoto1ID)
        #expect(await repository.lastCoverPhotoID == samplePhoto1ID)
        #expect(editor.photos.first?.id == samplePhoto1ID)
        #expect(editor.photos.first?.sortOrder == 0)

        await editor.deletePhoto(id: samplePhoto2ID)
        #expect(await repository.lastDeletedPhotoID == samplePhoto2ID)
        #expect(editor.photos.count == 1)

        // 16th photo is blocked client-side when listing already has 15 photos.
        let fullPhotos = (0..<15).map { index in
            makeSamplePhoto(
                id: "44444444-4444-4444-8444-4444444444\(index < 10 ? "0\(index)" : "\(index)")",
                url: "/uploads/listings/photo-\(index).png",
                sortOrder: index
            )
        }
        let fullEditor = ListingEditorViewModel(
            repository: repository,
            initialListing: makeSampleHostListing(status: .draft, photos: fullPhotos)
        )
        #expect(fullEditor.canUploadMorePhotos == false)
        await fullEditor.uploadPhoto(uploadData)
        #expect(
            fullEditor.fieldErrors[ListingFieldKey.photo] == "Listings can have at most 15 photos."
        )
        #expect(await repository.uploadPhotoCount == 1)

        // Server PHOTO_LIMIT_EXCEEDED error also maps cleanly to photo field error.
        let raceEditor = ListingEditorViewModel(
            repository: repository,
            initialListing: makeSampleHostListing(
                status: .draft,
                photos: Array(fullPhotos.prefix(14))
            )
        )
        await repository.setUploadPhotoResponses([
            .failure(
                ListingError.serverError(
                    statusCode: 400,
                    code: "PHOTO_LIMIT_EXCEEDED",
                    message: "A listing can have at most 15 photos.",
                    fieldErrors: [:],
                    missingFields: []
                )
            )
        ])
        await raceEditor.uploadPhoto(uploadData)
        #expect(
            raceEditor.fieldErrors[ListingFieldKey.photo] == "A listing can have at most 15 photos."
        )
    }

    @Test("Publishes, unlists, blocks deleting last published photo, handles 403 and offline retry")
    @MainActor
    func transitionsStatusAndHandlesErrorsAndRetry() async throws {
        let baseURL = try #require(URL(string: "http://127.0.0.1:23313"))
        let repository = FakeListingRepository(apiBaseURL: baseURL)

        let photo1 = makeSamplePhoto()
        let draft = makeSampleHostListing(status: .draft, photos: [photo1])
        let published = makeSampleHostListing(status: .published, photos: [photo1])
        let unlisted = makeSampleHostListing(status: .unlisted, photos: [photo1])

        await repository.setStatusResponses([
            .failure(ListingError.networkUnavailable),
            .success(published),
            .success(unlisted),
        ])
        await repository.setDeletePhotoResponses([
            .failure(
                ListingError.serverError(
                    statusCode: 400,
                    code: "CANNOT_DELETE_LAST_PHOTO",
                    message: "Published listings must keep at least one photo.",
                    fieldErrors: [:],
                    missingFields: []
                )
            )
        ])
        await repository.setUpdateResponses([
            .failure(
                ListingError.serverError(
                    statusCode: 403,
                    code: "FORBIDDEN",
                    message: "You do not have permission to modify this listing.",
                    fieldErrors: [:],
                    missingFields: []
                )
            )
        ])

        let editor = ListingEditorViewModel(repository: repository, initialListing: draft)

        // Network failure on publish recovers via retryLastAction().
        await editor.changeStatus(to: .published)
        #expect(editor.isNetworkError == true)
        #expect(editor.status == .draft)

        await editor.retryLastAction()
        #expect(editor.isNetworkError == false)
        #expect(editor.status == .published)
        #expect(editor.infoMessage == "Listing published.")

        // Deleting last photo of a published listing shows CANNOT_DELETE_LAST_PHOTO error.
        await editor.deletePhoto(id: samplePhoto1ID)
        #expect(editor.bannerError == "Published listings must keep at least one photo.")
        #expect(editor.photos.count == 1)

        // Unlisting succeeds.
        await editor.changeStatus(to: .unlisted)
        #expect(editor.status == .unlisted)
        #expect(editor.infoMessage == "Listing unlisted.")

        // 403 FORBIDDEN surfaces bannerError and does not replay on retryLastAction().
        editor.title = "Updated Title"
        _ = await editor.saveListing()
        #expect(editor.bannerError == "You do not have permission to modify this listing.")
        #expect(editor.isNetworkError == false)
        #expect(await repository.updateCount == 1)

        await editor.retryLastAction()
        #expect(await repository.updateCount == 1)
    }
}
