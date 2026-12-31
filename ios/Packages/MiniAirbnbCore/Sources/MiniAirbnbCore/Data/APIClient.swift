import Foundation

public final class APIClient: Sendable {
    public typealias DataLoader = @Sendable (URLRequest) async throws -> (Data, URLResponse)

    public let baseURL: URL
    private let dataLoader: DataLoader

    public init(baseURL: URL, dataLoader: @escaping DataLoader) {
        self.baseURL = baseURL
        self.dataLoader = dataLoader
    }

    public convenience init(
        baseURL: URL,
        session: URLSession = APIClient.makeDefaultSession()
    ) {
        self.init(baseURL: baseURL) { request in
            try await session.data(for: request)
        }
    }

    public static func makeDefaultSession() -> URLSession {
        let configuration = URLSessionConfiguration.default
        configuration.timeoutIntervalForRequest = 10
        configuration.timeoutIntervalForResource = 20
        // Fail fast when the local API is offline so the UI can show Retry immediately.
        configuration.waitsForConnectivity = false
        return URLSession(configuration: configuration)
    }

    public static func parseBaseURL(_ rawValue: String?, fallback: URL) -> URL {
        guard let rawValue else {
            return fallback
        }

        let trimmed = rawValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
            !trimmed.contains("$("),
            var components = URLComponents(string: trimmed),
            let scheme = components.scheme?.lowercased(),
            scheme == "http" || scheme == "https",
            let host = components.host,
            !host.isEmpty
        else {
            return fallback
        }

        components.path = trimTrailingSlashes(components.path)
        components.query = nil
        components.fragment = nil
        return components.url ?? fallback
    }

    // Stored media paths stay relative (/uploads/...) so each platform resolves its own host.
    public func resolveMediaURL(path: String) -> URL? {
        guard var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false),
            let scheme = components.scheme?.lowercased(),
            scheme == "http" || scheme == "https",
            let host = components.host,
            !host.isEmpty
        else {
            return nil
        }

        let trimmed = path.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
            !trimmed.contains("\0"),
            !trimmed.contains("\\"),
            !trimmed.hasPrefix("//"),
            !trimmed.contains(":")
        else {
            return nil
        }

        let normalized = trimmed.hasPrefix("/") ? trimmed : "/\(trimmed)"
        let segments = normalized.split(separator: "/", omittingEmptySubsequences: true)

        guard segments.count >= 2,
            segments[0] == "uploads",
            segments.allSatisfy(Self.isSafeUploadSegment)
        else {
            return nil
        }

        let cleanedBasePath = Self.trimTrailingSlashes(components.path)
        components.path = "\(cleanedBasePath)/\(segments.joined(separator: "/"))"
        components.query = nil
        components.fragment = nil
        return components.url
    }

    public func fetchHealth() async throws -> HealthStatus {
        guard let endpointURL = makeEndpointURL(path: "/health") else {
            throw AppError.invalidResponse
        }

        var request = URLRequest(url: endpointURL)
        request.httpMethod = "GET"
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.cachePolicy = .reloadIgnoringLocalCacheData

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await dataLoader(request)
        } catch is CancellationError {
            throw CancellationError()
        } catch let urlError as URLError where urlError.code == .cancelled {
            throw CancellationError()
        } catch {
            throw AppError.networkUnavailable
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw AppError.invalidResponse
        }

        let decoder = JSONDecoder()

        if httpResponse.statusCode == 200 {
            guard let health = try? decoder.decode(HealthStatus.self, from: data),
                health.status == "ok",
                health.database == "connected",
                !health.mailer.host.isEmpty,
                (1...65_535).contains(health.mailer.port),
                !health.timestamp.isEmpty
            else {
                throw AppError.invalidResponse
            }
            return health
        }

        if let envelope = try? decoder.decode(APIErrorEnvelope.self, from: data),
            !envelope.error.code.isEmpty,
            !envelope.error.message.isEmpty
        {
            throw AppError.serverError(
                code: envelope.error.code,
                message: envelope.error.message
            )
        }

        throw AppError.invalidResponse
    }

    public func register(_ payload: RegisterPayload) async throws -> AuthSessionResponse {
        let response: AuthSessionResponse = try await sendAuthRequest(
            path: "/api/v1/auth/register",
            method: "POST",
            body: payload,
            expectedStatusCodes: [201]
        )
        guard !response.token.isEmpty else {
            throw AuthError.invalidResponse
        }
        return response
    }

    public func login(_ payload: LoginPayload) async throws -> AuthSessionResponse {
        let response: AuthSessionResponse = try await sendAuthRequest(
            path: "/api/v1/auth/login",
            method: "POST",
            body: payload,
            expectedStatusCodes: [200]
        )
        guard !response.token.isEmpty else {
            throw AuthError.invalidResponse
        }
        return response
    }

    public func logout(bearerToken: String) async throws -> OkResponse {
        let response: OkResponse = try await sendAuthRequest(
            path: "/api/v1/auth/logout",
            method: "POST",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
        guard response.ok else {
            throw AuthError.invalidResponse
        }
        return response
    }

    public func fetchMe(bearerToken: String) async throws -> AuthMeResponse {
        try await sendAuthRequest(
            path: "/api/v1/auth/me",
            method: "GET",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func forgotPassword(_ payload: ForgotPasswordPayload) async throws -> MessageResponse {
        let response: MessageResponse = try await sendAuthRequest(
            path: "/api/v1/auth/forgot-password",
            method: "POST",
            body: payload,
            expectedStatusCodes: [200]
        )
        guard !response.message.isEmpty else {
            throw AuthError.invalidResponse
        }
        return response
    }

    public func resetPassword(_ payload: ResetPasswordPayload) async throws -> MessageResponse {
        let response: MessageResponse = try await sendAuthRequest(
            path: "/api/v1/auth/reset-password",
            method: "POST",
            body: payload,
            expectedStatusCodes: [200]
        )
        guard !response.message.isEmpty else {
            throw AuthError.invalidResponse
        }
        return response
    }

    public func fetchProfile(bearerToken: String) async throws -> AuthMeResponse {
        try await sendAuthRequest(
            path: "/api/v1/profile",
            method: "GET",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func updateProfile(
        _ payload: UpdateProfilePayload,
        bearerToken: String
    ) async throws -> AuthMeResponse {
        try await sendAuthRequest(
            path: "/api/v1/profile",
            method: "PATCH",
            body: payload,
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func updateActiveMode(
        _ payload: UpdateModePayload,
        bearerToken: String
    ) async throws -> AuthMeResponse {
        try await sendAuthRequest(
            path: "/api/v1/profile/mode",
            method: "PATCH",
            body: payload,
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func uploadAvatar(
        _ avatar: AvatarUploadData,
        bearerToken: String
    ) async throws -> AuthMeResponse {
        let boundary = "MiniAirbnb-\(UUID().uuidString)"
        guard
            let bodyData = Self.makeMultipartFileBody(
                fieldName: "avatar",
                data: avatar.data,
                filename: avatar.filename,
                mimeType: avatar.mimeType,
                fallbackStem: "avatar",
                boundary: boundary
            )
        else {
            throw AuthError.invalidResponse
        }
        return try await sendAuthRequest(
            path: "/api/v1/profile/avatar",
            method: "POST",
            bodyData: bodyData,
            contentType: "multipart/form-data; boundary=\(boundary)",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    // MARK: - Listings

    public func fetchHostListings(bearerToken: String) async throws -> HostListingsResponse {
        try await sendListingRequest(
            path: "/api/v1/host/listings",
            method: "GET",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func fetchHostListing(
        id listingID: String,
        bearerToken: String
    ) async throws -> HostListingResponse {
        let safeListingID = try Self.validatePathIdentifier(listingID)
        return try await sendListingRequest(
            path: "/api/v1/host/listings/\(safeListingID)",
            method: "GET",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func createHostListing(
        _ payload: CreateHostListingPayload,
        bearerToken: String
    ) async throws -> HostListingResponse {
        try await sendListingRequest(
            path: "/api/v1/host/listings",
            method: "POST",
            body: payload,
            bearerToken: bearerToken,
            expectedStatusCodes: [201]
        )
    }

    public func updateHostListing(
        id listingID: String,
        payload: UpdateHostListingPayload,
        bearerToken: String
    ) async throws -> HostListingResponse {
        let safeListingID = try Self.validatePathIdentifier(listingID)
        return try await sendListingRequest(
            path: "/api/v1/host/listings/\(safeListingID)",
            method: "PATCH",
            body: payload,
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func updateHostListingStatus(
        id listingID: String,
        payload: UpdateListingStatusPayload,
        bearerToken: String
    ) async throws -> HostListingResponse {
        let safeListingID = try Self.validatePathIdentifier(listingID)
        return try await sendListingRequest(
            path: "/api/v1/host/listings/\(safeListingID)/status",
            method: "PATCH",
            body: payload,
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func uploadListingPhoto(
        listingID: String,
        photo: ListingPhotoUploadData,
        bearerToken: String
    ) async throws -> ListingPhotoCreatedResponse {
        let safeListingID = try Self.validatePathIdentifier(listingID)
        let boundary = "MiniAirbnb-\(UUID().uuidString)"
        guard
            let bodyData = Self.makeMultipartFileBody(
                fieldName: "photo",
                data: photo.data,
                filename: photo.filename,
                mimeType: photo.mimeType,
                fallbackStem: "photo",
                boundary: boundary
            )
        else {
            throw ListingError.invalidResponse
        }
        return try await sendListingRequest(
            path: "/api/v1/host/listings/\(safeListingID)/photos",
            method: "POST",
            bodyData: bodyData,
            contentType: "multipart/form-data; boundary=\(boundary)",
            bearerToken: bearerToken,
            expectedStatusCodes: [201]
        )
    }

    public func reorderListingPhotos(
        listingID: String,
        payload: ReorderListingPhotosPayload,
        bearerToken: String
    ) async throws -> HostListingResponse {
        let safeListingID = try Self.validatePathIdentifier(listingID)
        return try await sendListingRequest(
            path: "/api/v1/host/listings/\(safeListingID)/photos/order",
            method: "PUT",
            body: payload,
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func setListingCoverPhoto(
        listingID: String,
        photoID: String,
        bearerToken: String
    ) async throws -> HostListingResponse {
        let safeListingID = try Self.validatePathIdentifier(listingID)
        let safePhotoID = try Self.validatePathIdentifier(photoID)
        return try await sendListingRequest(
            path: "/api/v1/host/listings/\(safeListingID)/photos/\(safePhotoID)/cover",
            method: "PATCH",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func deleteListingPhoto(
        listingID: String,
        photoID: String,
        bearerToken: String
    ) async throws -> HostListingResponse {
        let safeListingID = try Self.validatePathIdentifier(listingID)
        let safePhotoID = try Self.validatePathIdentifier(photoID)
        return try await sendListingRequest(
            path: "/api/v1/host/listings/\(safeListingID)/photos/\(safePhotoID)",
            method: "DELETE",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func fetchPublicListings() async throws -> PublicListingsResponse {
        try await sendListingRequest(
            path: "/api/v1/listings",
            method: "GET",
            bearerToken: nil,
            expectedStatusCodes: [200]
        )
    }

    // MARK: - Public Explore, Detail & Quote

    public func searchPublicListings(
        query: ListingSearchQuery = ListingSearchQuery(),
        bearerToken: String? = nil
    ) async throws -> PublicListingsResponse {
        var queryItems: [URLQueryItem] = []

        if let rawQuery = query.query {
            let trimmed = rawQuery.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                queryItems.append(URLQueryItem(name: "q", value: trimmed))
            }
        }

        if let rawCheckIn = query.checkIn {
            let trimmed = rawCheckIn.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                queryItems.append(URLQueryItem(name: "check_in", value: trimmed))
            }
        }

        if let rawCheckOut = query.checkOut {
            let trimmed = rawCheckOut.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                queryItems.append(URLQueryItem(name: "check_out", value: trimmed))
            }
        }

        if let guests = query.guests {
            queryItems.append(URLQueryItem(name: "guests", value: String(guests)))
        }

        if let minPriceCents = query.minPriceCents {
            queryItems.append(
                URLQueryItem(name: "min_price_cents", value: String(minPriceCents))
            )
        }

        if let maxPriceCents = query.maxPriceCents {
            queryItems.append(
                URLQueryItem(name: "max_price_cents", value: String(maxPriceCents))
            )
        }

        if let propertyType = query.propertyType {
            queryItems.append(URLQueryItem(name: "property_type", value: propertyType.rawValue))
        }

        let dedupedAmenities = ListingValidation.deduplicateAmenities(query.amenities)
        if !dedupedAmenities.isEmpty {
            let joined = dedupedAmenities.map(\.rawValue).joined(separator: ",")
            queryItems.append(URLQueryItem(name: "amenities", value: joined))
        }

        if query.sort != .newest {
            queryItems.append(URLQueryItem(name: "sort", value: query.sort.rawValue))
        }

        return try await sendExploreRequest(
            path: "/api/v1/listings",
            queryItems: queryItems,
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func fetchPublicListingDetail(
        id: String,
        month: String? = nil,
        bearerToken: String? = nil
    ) async throws -> PublicListingDetailResponse {
        guard let safeListingID = Self.sanitizePathIdentifier(id) else {
            throw ExploreError.invalidResponse
        }

        var queryItems: [URLQueryItem] = []
        if let month {
            let trimmedMonth = month.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmedMonth.isEmpty {
                queryItems.append(URLQueryItem(name: "month", value: trimmedMonth))
            }
        }

        return try await sendExploreRequest(
            path: "/api/v1/listings/\(safeListingID)",
            queryItems: queryItems,
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func fetchListingQuote(
        listingID: String,
        checkIn: String,
        checkOut: String,
        guests: Int
    ) async throws -> ListingQuoteResponse {
        guard let safeListingID = Self.sanitizePathIdentifier(listingID) else {
            throw ExploreError.invalidResponse
        }

        let queryItems = [
            URLQueryItem(
                name: "check_in",
                value: checkIn.trimmingCharacters(in: .whitespacesAndNewlines)
            ),
            URLQueryItem(
                name: "check_out",
                value: checkOut.trimmingCharacters(in: .whitespacesAndNewlines)
            ),
            URLQueryItem(name: "guests", value: String(guests)),
        ]

        return try await sendExploreRequest(
            path: "/api/v1/listings/\(safeListingID)/quote",
            queryItems: queryItems,
            expectedStatusCodes: [200]
        )
    }

    private func sendExploreRequest<Response: Decodable>(
        path: String,
        queryItems: [URLQueryItem] = [],
        bearerToken: String? = nil,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        guard let endpointURL = makeEndpointURL(path: path, queryItems: queryItems) else {
            throw ExploreError.invalidResponse
        }

        var request = URLRequest(url: endpointURL)
        request.httpMethod = "GET"
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        // Public explore endpoints never rely on URLSession cookies.
        request.httpShouldHandleCookies = false

        // Attach optional Bearer token so explore marks is_favorited and detail unlocks address.
        if let bearerToken {
            let trimmedToken = bearerToken.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmedToken.isEmpty,
                !trimmedToken.contains("\r"),
                !trimmedToken.contains("\n")
            {
                request.setValue("Bearer \(trimmedToken)", forHTTPHeaderField: "Authorization")
            }
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await dataLoader(request)
        } catch is CancellationError {
            throw CancellationError()
        } catch let urlError as URLError where urlError.code == .cancelled {
            throw CancellationError()
        } catch {
            throw ExploreError.networkUnavailable
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw ExploreError.invalidResponse
        }

        let decoder = JSONDecoder()

        if expectedStatusCodes.contains(httpResponse.statusCode) {
            guard let decoded = try? decoder.decode(Response.self, from: data) else {
                throw ExploreError.invalidResponse
            }
            return decoded
        }

        if httpResponse.statusCode == 404 {
            throw ExploreError.notFound
        }

        if let envelope = try? decoder.decode(AuthErrorEnvelope.self, from: data),
            !envelope.error.code.isEmpty,
            !envelope.error.message.isEmpty
        {
            let fieldErrors = Self.extractFieldErrors(
                details: envelope.error.details,
                fallbackMessage: envelope.error.message
            )
            throw ExploreError.serverError(
                statusCode: httpResponse.statusCode,
                code: envelope.error.code,
                message: envelope.error.message,
                fieldErrors: fieldErrors
            )
        }

        throw ExploreError.invalidResponse
    }

    // MARK: - Host Calendar

    public func fetchHostListingCalendar(
        listingID: String,
        month: String? = nil,
        bearerToken: String
    ) async throws -> HostCalendarMonthResponse {
        guard let safeListingID = Self.sanitizePathIdentifier(listingID) else {
            throw CalendarError.invalidResponse
        }

        var queryItems: [URLQueryItem] = []
        if let month {
            let trimmedMonth = month.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmedMonth.isEmpty {
                queryItems.append(URLQueryItem(name: "month", value: trimmedMonth))
            }
        }

        return try await sendCalendarRequest(
            path: "/api/v1/host/listings/\(safeListingID)/calendar",
            queryItems: queryItems,
            method: "GET",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func blockHostListingDates(
        listingID: String,
        payload: BlockDatesPayload,
        bearerToken: String
    ) async throws -> BlockDatesResponse {
        guard let safeListingID = Self.sanitizePathIdentifier(listingID) else {
            throw CalendarError.invalidResponse
        }

        return try await sendCalendarRequest(
            path: "/api/v1/host/listings/\(safeListingID)/calendar/blocked-dates",
            method: "POST",
            body: payload,
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func unblockHostListingDates(
        listingID: String,
        startDate: String,
        endDate: String,
        bearerToken: String
    ) async throws -> UnblockDatesResponse {
        guard let safeListingID = Self.sanitizePathIdentifier(listingID) else {
            throw CalendarError.invalidResponse
        }

        let queryItems = [
            URLQueryItem(name: "start_date", value: startDate),
            URLQueryItem(name: "end_date", value: endDate),
        ]

        return try await sendCalendarRequest(
            path: "/api/v1/host/listings/\(safeListingID)/calendar/blocked-dates",
            queryItems: queryItems,
            method: "DELETE",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    private func sendCalendarRequest<Body: Encodable, Response: Decodable>(
        path: String,
        queryItems: [URLQueryItem] = [],
        method: String,
        body: Body,
        bearerToken: String,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        let encodedBody: Data
        do {
            encodedBody = try JSONEncoder().encode(body)
        } catch {
            throw CalendarError.invalidResponse
        }

        return try await sendCalendarRequest(
            path: path,
            queryItems: queryItems,
            method: method,
            bodyData: encodedBody,
            bearerToken: bearerToken,
            expectedStatusCodes: expectedStatusCodes
        )
    }

    private func sendCalendarRequest<Response: Decodable>(
        path: String,
        queryItems: [URLQueryItem] = [],
        method: String,
        bodyData: Data? = nil,
        bearerToken: String,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        guard let endpointURL = makeEndpointURL(path: path, queryItems: queryItems) else {
            throw CalendarError.invalidResponse
        }

        var request = URLRequest(url: endpointURL)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        // Native clients authenticate strictly via Bearer tokens, never URLSession cookies.
        request.httpShouldHandleCookies = false

        if let bodyData {
            request.httpBody = bodyData
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }

        let trimmedToken = bearerToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedToken.isEmpty,
            !trimmedToken.contains("\r"),
            !trimmedToken.contains("\n")
        else {
            throw CalendarError.invalidResponse
        }
        request.setValue("Bearer \(trimmedToken)", forHTTPHeaderField: "Authorization")

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await dataLoader(request)
        } catch is CancellationError {
            throw CancellationError()
        } catch let urlError as URLError where urlError.code == .cancelled {
            throw CancellationError()
        } catch {
            throw CalendarError.networkUnavailable
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw CalendarError.invalidResponse
        }

        let decoder = JSONDecoder()

        if expectedStatusCodes.contains(httpResponse.statusCode) {
            guard let decoded = try? decoder.decode(Response.self, from: data) else {
                throw CalendarError.invalidResponse
            }
            return decoded
        }

        if let envelope = try? decoder.decode(AuthErrorEnvelope.self, from: data),
            !envelope.error.code.isEmpty,
            !envelope.error.message.isEmpty
        {
            let fieldErrors = Self.extractFieldErrors(
                details: envelope.error.details,
                fallbackMessage: envelope.error.message
            )
            let conflictingDates = Self.extractConflictingDates(details: envelope.error.details)
            throw CalendarError.serverError(
                statusCode: httpResponse.statusCode,
                code: envelope.error.code,
                message: envelope.error.message,
                fieldErrors: fieldErrors,
                conflictingDates: conflictingDates
            )
        }

        throw CalendarError.invalidResponse
    }

    // MARK: - Bookings & Trips

    public func createBookingRequest(
        bearerToken: String,
        payload: CreateBookingPayload
    ) async throws -> BookingRequestResponse {
        try await sendBookingRequest(
            path: "/api/v1/bookings",
            method: "POST",
            body: payload,
            bearerToken: bearerToken,
            expectedStatusCodes: [201]
        )
    }

    public func fetchGuestTrips(
        bearerToken: String,
        status: BookingStatus? = nil,
        group: BookingStatusGroup? = nil
    ) async throws -> GuestTripsResponse {
        var queryItems: [URLQueryItem] = []
        if let status {
            queryItems.append(URLQueryItem(name: "status", value: status.rawValue))
        }
        if let group {
            queryItems.append(URLQueryItem(name: "group", value: group.rawValue))
        }

        return try await sendBookingRequest(
            path: "/api/v1/bookings/trips",
            queryItems: queryItems,
            method: "GET",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func fetchGuestBookingDetail(
        bearerToken: String,
        id: String
    ) async throws -> BookingRequestResponse {
        guard let safeBookingID = Self.sanitizePathIdentifier(id) else {
            throw BookingError.invalidResponse
        }

        return try await sendBookingRequest(
            path: "/api/v1/bookings/\(safeBookingID)",
            method: "GET",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func fetchGuestBookingCancelPreview(
        bearerToken: String,
        id: String
    ) async throws -> CancelBookingPreviewResponse {
        guard let safeBookingID = Self.sanitizePathIdentifier(id) else {
            throw BookingError.invalidResponse
        }

        return try await sendBookingRequest(
            path: "/api/v1/bookings/\(safeBookingID)/cancel-preview",
            method: "GET",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func cancelGuestBooking(
        bearerToken: String,
        id: String,
        payload: GuestCancelBookingPayload? = nil
    ) async throws -> BookingRequestResponse {
        guard let safeBookingID = Self.sanitizePathIdentifier(id) else {
            throw BookingError.invalidResponse
        }

        let path = "/api/v1/bookings/\(safeBookingID)/cancel"
        if let payload {
            return try await sendBookingRequest(
                path: path,
                method: "POST",
                body: payload,
                bearerToken: bearerToken,
                expectedStatusCodes: [200]
            )
        }

        return try await sendBookingRequest(
            path: path,
            method: "POST",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    // MARK: - Host Bookings

    public func fetchHostBookings(
        bearerToken: String,
        status: BookingStatus? = nil,
        group: BookingStatusGroup? = nil
    ) async throws -> HostBookingsResponse {
        var queryItems: [URLQueryItem] = []
        if let status {
            queryItems.append(URLQueryItem(name: "status", value: status.rawValue))
        }
        if let group {
            queryItems.append(URLQueryItem(name: "group", value: group.rawValue))
        }

        return try await sendBookingRequest(
            path: "/api/v1/host/bookings",
            queryItems: queryItems,
            method: "GET",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func fetchHostBookingDetail(
        bearerToken: String,
        id: String
    ) async throws -> HostBookingResponse {
        guard let safeBookingID = Self.sanitizePathIdentifier(id) else {
            throw BookingError.invalidResponse
        }

        return try await sendBookingRequest(
            path: "/api/v1/host/bookings/\(safeBookingID)",
            method: "GET",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func confirmHostBooking(
        bearerToken: String,
        id: String
    ) async throws -> ConfirmHostBookingResponse {
        guard let safeBookingID = Self.sanitizePathIdentifier(id) else {
            throw BookingError.invalidResponse
        }

        return try await sendBookingRequest(
            path: "/api/v1/host/bookings/\(safeBookingID)/confirm",
            method: "POST",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func declineHostBooking(
        bearerToken: String,
        id: String,
        payload: DeclineHostBookingPayload? = nil
    ) async throws -> HostBookingResponse {
        guard let safeBookingID = Self.sanitizePathIdentifier(id) else {
            throw BookingError.invalidResponse
        }

        let path = "/api/v1/host/bookings/\(safeBookingID)/decline"
        if let payload {
            return try await sendBookingRequest(
                path: path,
                method: "POST",
                body: payload,
                bearerToken: bearerToken,
                expectedStatusCodes: [200]
            )
        }

        return try await sendBookingRequest(
            path: path,
            method: "POST",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func cancelHostBooking(
        bearerToken: String,
        id: String,
        payload: HostCancelBookingPayload
    ) async throws -> HostBookingResponse {
        guard let safeBookingID = Self.sanitizePathIdentifier(id) else {
            throw BookingError.invalidResponse
        }

        return try await sendBookingRequest(
            path: "/api/v1/host/bookings/\(safeBookingID)/cancel",
            method: "POST",
            body: payload,
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    // MARK: - Conversations & Messaging

    public func createOrOpenConversation(
        bearerToken: String,
        payload: CreateOrOpenConversationPayload
    ) async throws -> ConversationResponse {
        try await sendConversationRequest(
            path: "/api/v1/conversations",
            method: "POST",
            body: payload,
            bearerToken: bearerToken,
            expectedStatusCodes: [200, 201]
        )
    }

    public func fetchConversations(
        bearerToken: String
    ) async throws -> ConversationsListResponse {
        try await sendConversationRequest(
            path: "/api/v1/conversations",
            method: "GET",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func fetchConversationDetail(
        bearerToken: String,
        id: String
    ) async throws -> ConversationDetailResponse {
        guard let safeConversationID = Self.sanitizePathIdentifier(id) else {
            throw ConversationError.invalidResponse
        }

        return try await sendConversationRequest(
            path: "/api/v1/conversations/\(safeConversationID)",
            method: "GET",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    public func sendConversationMessage(
        bearerToken: String,
        conversationID: String,
        payload: SendConversationMessagePayload
    ) async throws -> SendConversationMessageResponse {
        guard let safeConversationID = Self.sanitizePathIdentifier(conversationID) else {
            throw ConversationError.invalidResponse
        }

        return try await sendConversationRequest(
            path: "/api/v1/conversations/\(safeConversationID)/messages",
            method: "POST",
            body: payload,
            bearerToken: bearerToken,
            expectedStatusCodes: [201]
        )
    }

    public func markConversationRead(
        bearerToken: String,
        conversationID: String
    ) async throws -> MarkConversationReadResponse {
        guard let safeConversationID = Self.sanitizePathIdentifier(conversationID) else {
            throw ConversationError.invalidResponse
        }

        return try await sendConversationRequest(
            path: "/api/v1/conversations/\(safeConversationID)/read",
            method: "POST",
            bearerToken: bearerToken,
            expectedStatusCodes: [200]
        )
    }

    private func sendConversationRequest<Body: Encodable, Response: Decodable>(
        path: String,
        method: String,
        body: Body,
        bearerToken: String,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        let encodedBody: Data
        do {
            encodedBody = try JSONEncoder().encode(body)
        } catch {
            throw ConversationError.invalidResponse
        }

        return try await sendConversationRequest(
            path: path,
            method: method,
            bodyData: encodedBody,
            bearerToken: bearerToken,
            expectedStatusCodes: expectedStatusCodes
        )
    }

    private func sendConversationRequest<Response: Decodable>(
        path: String,
        method: String,
        bodyData: Data? = nil,
        bearerToken: String,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        guard let endpointURL = makeEndpointURL(path: path) else {
            throw ConversationError.invalidResponse
        }

        var request = URLRequest(url: endpointURL)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        // Native clients authenticate strictly via Bearer tokens, never URLSession cookies.
        request.httpShouldHandleCookies = false

        if let bodyData {
            request.httpBody = bodyData
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }

        let trimmedToken = bearerToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedToken.isEmpty else {
            throw ConversationError.unauthorized
        }
        guard !trimmedToken.contains("\r"), !trimmedToken.contains("\n") else {
            throw ConversationError.invalidResponse
        }
        request.setValue("Bearer \(trimmedToken)", forHTTPHeaderField: "Authorization")

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await dataLoader(request)
        } catch is CancellationError {
            throw CancellationError()
        } catch let urlError as URLError where urlError.code == .cancelled {
            throw CancellationError()
        } catch {
            throw ConversationError.network(ConversationError.defaultNetworkMessage)
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw ConversationError.invalidResponse
        }

        let decoder = JSONDecoder()

        if expectedStatusCodes.contains(httpResponse.statusCode) {
            guard let decoded = try? decoder.decode(Response.self, from: data) else {
                throw ConversationError.invalidResponse
            }
            return decoded
        }

        let envelope = try? decoder.decode(AuthErrorEnvelope.self, from: data)
        let validEnvelope = envelope.flatMap { decoded -> AuthErrorEnvelope? in
            decoded.error.code.isEmpty || decoded.error.message.isEmpty ? nil : decoded
        }

        switch httpResponse.statusCode {
        case 401:
            throw ConversationError.unauthorized
        case 403:
            throw ConversationError.forbidden(
                validEnvelope?.error.message
                    ?? "You do not have permission to access this conversation."
            )
        case 404:
            throw ConversationError.notFound(
                validEnvelope?.error.message ?? "This conversation could not be found."
            )
        case 400:
            guard let validEnvelope else {
                throw ConversationError.invalidResponse
            }
            let fieldErrors = Self.extractFieldErrors(
                details: validEnvelope.error.details,
                fallbackMessage: validEnvelope.error.message
            )
            if validEnvelope.error.code == "VALIDATION_ERROR" || !fieldErrors.isEmpty {
                throw ConversationError.validation(
                    fieldErrors: fieldErrors,
                    message: validEnvelope.error.message
                )
            }
            throw ConversationError.api(
                code: validEnvelope.error.code,
                message: validEnvelope.error.message
            )
        default:
            if let validEnvelope {
                throw ConversationError.api(
                    code: validEnvelope.error.code,
                    message: validEnvelope.error.message
                )
            }
            throw ConversationError.invalidResponse
        }
    }

    // MARK: - Notifications

    public func fetchNotifications(
        token: String,
        unreadOnly: Bool = false,
        limit: Int = NotificationConstraints.defaultLimit
    ) async throws -> NotificationsListResponse {
        let queryItems = [
            URLQueryItem(name: "unread_only", value: unreadOnly ? "true" : "false"),
            URLQueryItem(name: "limit", value: String(limit)),
        ]
        return try await sendNotificationRequest(
            path: "/api/v1/notifications",
            queryItems: queryItems,
            method: "GET",
            token: token,
            expectedStatusCodes: [200]
        )
    }

    public func fetchUnreadNotificationCount(
        token: String
    ) async throws -> UnreadNotificationCountResponse {
        try await sendNotificationRequest(
            path: "/api/v1/notifications/unread-count",
            method: "GET",
            token: token,
            expectedStatusCodes: [200]
        )
    }

    public func markNotificationRead(
        token: String,
        id: String
    ) async throws -> MarkNotificationReadResponse {
        guard let safeNotificationID = Self.sanitizePathIdentifier(id) else {
            throw NotificationError.invalidResponse
        }

        return try await sendNotificationRequest(
            path: "/api/v1/notifications/\(safeNotificationID)/read",
            method: "POST",
            token: token,
            expectedStatusCodes: [200]
        )
    }

    public func markAllNotificationsRead(
        token: String
    ) async throws -> MarkAllNotificationsReadResponse {
        try await sendNotificationRequest(
            path: "/api/v1/notifications/read-all",
            method: "POST",
            token: token,
            expectedStatusCodes: [200]
        )
    }

    private func sendNotificationRequest<Response: Decodable>(
        path: String,
        queryItems: [URLQueryItem] = [],
        method: String,
        token: String,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        guard let endpointURL = makeEndpointURL(path: path, queryItems: queryItems) else {
            throw NotificationError.invalidResponse
        }

        var request = URLRequest(url: endpointURL)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        // Native clients authenticate strictly via Bearer tokens, never URLSession cookies.
        request.httpShouldHandleCookies = false

        let trimmedToken = token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedToken.isEmpty else {
            throw NotificationError.unauthorized
        }
        guard !trimmedToken.contains("\r"), !trimmedToken.contains("\n") else {
            throw NotificationError.invalidResponse
        }
        request.setValue("Bearer \(trimmedToken)", forHTTPHeaderField: "Authorization")

        try Task.checkCancellation()

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await dataLoader(request)
        } catch is CancellationError {
            throw CancellationError()
        } catch let urlError as URLError where urlError.code == .cancelled {
            throw CancellationError()
        } catch {
            throw NotificationError.network(NotificationError.defaultNetworkMessage)
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw NotificationError.invalidResponse
        }

        let decoder = JSONDecoder()

        if expectedStatusCodes.contains(httpResponse.statusCode) {
            guard let decoded = try? decoder.decode(Response.self, from: data) else {
                throw NotificationError.invalidResponse
            }
            return decoded
        }

        let envelope = try? decoder.decode(AuthErrorEnvelope.self, from: data)
        let validEnvelope = envelope.flatMap { decoded -> AuthErrorEnvelope? in
            decoded.error.code.isEmpty || decoded.error.message.isEmpty ? nil : decoded
        }

        switch httpResponse.statusCode {
        case 401:
            throw NotificationError.unauthorized
        case 403:
            throw NotificationError.forbidden(
                validEnvelope?.error.message
                    ?? "You do not have permission to access this notification."
            )
        case 404:
            throw NotificationError.notFound(
                validEnvelope?.error.message ?? "This notification could not be found."
            )
        case 400:
            guard let validEnvelope else {
                throw NotificationError.invalidResponse
            }
            if validEnvelope.error.code == "VALIDATION_ERROR" {
                throw NotificationError.validation(validEnvelope.error.message)
            }
            throw NotificationError.server(validEnvelope.error.message)
        default:
            if let validEnvelope {
                throw NotificationError.server(validEnvelope.error.message)
            }
            if (500...599).contains(httpResponse.statusCode) {
                throw NotificationError.server(
                    "The server encountered an error (HTTP \(httpResponse.statusCode)). Tap Retry to try again."
                )
            }
            throw NotificationError.invalidResponse
        }
    }

    // MARK: - Favorites

    public func fetchFavorites(token: String) async throws -> FavoritesListResponse {
        try await sendFavoriteRequest(
            path: "/api/v1/favorites",
            method: "GET",
            token: token,
            expectedStatusCodes: [200]
        )
    }

    public func addFavorite(
        token: String,
        listingID: String
    ) async throws -> AddFavoriteResponse {
        guard let safeListingID = Self.sanitizePathIdentifier(listingID) else {
            throw FavoriteError.unexpected("Invalid listing identifier.")
        }

        return try await sendFavoriteRequest(
            path: "/api/v1/favorites/\(safeListingID)",
            method: "PUT",
            token: token,
            expectedStatusCodes: [200]
        )
    }

    public func removeFavorite(
        token: String,
        listingID: String
    ) async throws -> RemoveFavoriteResponse {
        guard let safeListingID = Self.sanitizePathIdentifier(listingID) else {
            throw FavoriteError.unexpected("Invalid listing identifier.")
        }

        return try await sendFavoriteRequest(
            path: "/api/v1/favorites/\(safeListingID)",
            method: "DELETE",
            token: token,
            expectedStatusCodes: [200]
        )
    }

    private func sendFavoriteRequest<Response: Decodable>(
        path: String,
        method: String,
        token: String,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        guard let endpointURL = makeEndpointURL(path: path) else {
            throw FavoriteError.unexpected()
        }

        var request = URLRequest(url: endpointURL)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        // Native clients authenticate strictly via Bearer tokens, never URLSession cookies.
        request.httpShouldHandleCookies = false

        let trimmedToken = token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedToken.isEmpty else {
            throw FavoriteError.unauthorized
        }
        guard !trimmedToken.contains("\r"), !trimmedToken.contains("\n") else {
            throw FavoriteError.unexpected()
        }
        request.setValue("Bearer \(trimmedToken)", forHTTPHeaderField: "Authorization")

        try Task.checkCancellation()

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await dataLoader(request)
        } catch is CancellationError {
            throw CancellationError()
        } catch let urlError as URLError where urlError.code == .cancelled {
            throw CancellationError()
        } catch {
            throw FavoriteError.network(FavoriteError.defaultNetworkMessage)
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw FavoriteError.unexpected()
        }

        let decoder = JSONDecoder()

        if expectedStatusCodes.contains(httpResponse.statusCode) {
            guard let decoded = try? decoder.decode(Response.self, from: data) else {
                throw FavoriteError.unexpected()
            }
            return decoded
        }

        let envelope = try? decoder.decode(AuthErrorEnvelope.self, from: data)
        let validEnvelope = envelope.flatMap { decoded -> AuthErrorEnvelope? in
            decoded.error.code.isEmpty || decoded.error.message.isEmpty ? nil : decoded
        }

        switch httpResponse.statusCode {
        case 401:
            throw FavoriteError.unauthorized
        case 403:
            throw FavoriteError.forbidden(validEnvelope?.error.message ?? "")
        case 404:
            throw FavoriteError.notFound(validEnvelope?.error.message ?? "")
        case 409:
            throw FavoriteError.conflict(
                code: validEnvelope?.error.code ?? "CONFLICT",
                message: validEnvelope?.error.message ?? ""
            )
        case 400:
            guard let validEnvelope else {
                throw FavoriteError.unexpected()
            }
            if validEnvelope.error.code == "VALIDATION_ERROR" {
                let fieldErrors = Self.extractFieldErrors(
                    details: validEnvelope.error.details,
                    fallbackMessage: validEnvelope.error.message
                )
                throw FavoriteError.validation(
                    fieldErrors: fieldErrors,
                    message: validEnvelope.error.message
                )
            }
            throw FavoriteError.unexpected(validEnvelope.error.message)
        default:
            if let validEnvelope {
                throw FavoriteError.unexpected(validEnvelope.error.message)
            }
            if (500...599).contains(httpResponse.statusCode) {
                throw FavoriteError.unexpected(
                    "The server encountered an error (HTTP \(httpResponse.statusCode)). Tap Retry to try again."
                )
            }
            throw FavoriteError.unexpected()
        }
    }

    // MARK: - Reviews

    public func createBookingReview(
        token: String,
        bookingID: String,
        payload: CreateBookingReviewPayload
    ) async throws -> CreateBookingReviewResponse {
        guard let safeBookingID = Self.sanitizePathIdentifier(bookingID) else {
            throw ReviewError.unexpected("Invalid booking identifier.")
        }

        return try await sendReviewRequest(
            path: "/api/v1/bookings/\(safeBookingID)/review",
            method: "POST",
            body: payload,
            token: token,
            expectedStatusCodes: [201]
        )
    }

    public func replyToReview(
        token: String,
        reviewID: String,
        payload: ReplyToReviewPayload
    ) async throws -> ReplyToReviewResponse {
        guard let safeReviewID = Self.sanitizePathIdentifier(reviewID) else {
            throw ReviewError.unexpected("Invalid review identifier.")
        }

        return try await sendReviewRequest(
            path: "/api/v1/reviews/\(safeReviewID)/reply",
            method: "POST",
            body: payload,
            token: token,
            expectedStatusCodes: [200]
        )
    }

    public func fetchHostReviews(
        token: String,
        listingID: String? = nil
    ) async throws -> HostReviewsResponse {
        var queryItems: [URLQueryItem] = []
        if let listingID {
            let trimmed = listingID.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                queryItems.append(URLQueryItem(name: "listing_id", value: trimmed))
            }
        }

        return try await sendReviewRequest(
            path: "/api/v1/host/reviews",
            queryItems: queryItems,
            method: "GET",
            token: token,
            expectedStatusCodes: [200]
        )
    }

    private func sendReviewRequest<Body: Encodable, Response: Decodable>(
        path: String,
        queryItems: [URLQueryItem] = [],
        method: String,
        body: Body,
        token: String,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        let encodedBody: Data
        do {
            encodedBody = try JSONEncoder().encode(body)
        } catch {
            throw ReviewError.unexpected()
        }

        return try await sendReviewRequest(
            path: path,
            queryItems: queryItems,
            method: method,
            bodyData: encodedBody,
            token: token,
            expectedStatusCodes: expectedStatusCodes
        )
    }

    private func sendReviewRequest<Response: Decodable>(
        path: String,
        queryItems: [URLQueryItem] = [],
        method: String,
        bodyData: Data? = nil,
        token: String,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        guard let endpointURL = makeEndpointURL(path: path, queryItems: queryItems) else {
            throw ReviewError.unexpected()
        }

        var request = URLRequest(url: endpointURL)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        // Native clients authenticate strictly via Bearer tokens, never URLSession cookies.
        request.httpShouldHandleCookies = false

        if let bodyData {
            request.httpBody = bodyData
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }

        let trimmedToken = token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedToken.isEmpty else {
            throw ReviewError.unauthorized
        }
        guard !trimmedToken.contains("\r"), !trimmedToken.contains("\n") else {
            throw ReviewError.unexpected()
        }
        request.setValue("Bearer \(trimmedToken)", forHTTPHeaderField: "Authorization")

        try Task.checkCancellation()

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await dataLoader(request)
        } catch is CancellationError {
            throw CancellationError()
        } catch let urlError as URLError where urlError.code == .cancelled {
            throw CancellationError()
        } catch {
            throw ReviewError.network(ReviewError.defaultNetworkMessage)
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw ReviewError.unexpected()
        }

        let decoder = JSONDecoder()

        if expectedStatusCodes.contains(httpResponse.statusCode) {
            guard let decoded = try? decoder.decode(Response.self, from: data) else {
                throw ReviewError.unexpected()
            }
            return decoded
        }

        let envelope = try? decoder.decode(AuthErrorEnvelope.self, from: data)
        let validEnvelope = envelope.flatMap { decoded -> AuthErrorEnvelope? in
            decoded.error.code.isEmpty || decoded.error.message.isEmpty ? nil : decoded
        }

        switch httpResponse.statusCode {
        case 401:
            throw ReviewError.unauthorized
        case 403:
            throw ReviewError.forbidden(validEnvelope?.error.message ?? "")
        case 404:
            throw ReviewError.notFound(validEnvelope?.error.message ?? "")
        case 409:
            throw ReviewError.conflict(
                code: validEnvelope?.error.code ?? "CONFLICT",
                message: validEnvelope?.error.message ?? ""
            )
        case 400:
            guard let validEnvelope else {
                throw ReviewError.unexpected()
            }
            if validEnvelope.error.code == "VALIDATION_ERROR" {
                let fieldErrors = Self.extractFieldErrors(
                    details: validEnvelope.error.details,
                    fallbackMessage: validEnvelope.error.message
                )
                throw ReviewError.validation(
                    fieldErrors: fieldErrors,
                    message: validEnvelope.error.message
                )
            }
            throw ReviewError.unexpected(validEnvelope.error.message)
        default:
            if let validEnvelope {
                throw ReviewError.unexpected(validEnvelope.error.message)
            }
            if (500...599).contains(httpResponse.statusCode) {
                throw ReviewError.unexpected(
                    "The server encountered an error (HTTP \(httpResponse.statusCode)). Tap Retry to try again."
                )
            }
            throw ReviewError.unexpected()
        }
    }

    private func sendBookingRequest<Body: Encodable, Response: Decodable>(
        path: String,
        queryItems: [URLQueryItem] = [],
        method: String,
        body: Body,
        bearerToken: String,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        let encodedBody: Data
        do {
            encodedBody = try JSONEncoder().encode(body)
        } catch {
            throw BookingError.invalidResponse
        }

        return try await sendBookingRequest(
            path: path,
            queryItems: queryItems,
            method: method,
            bodyData: encodedBody,
            bearerToken: bearerToken,
            expectedStatusCodes: expectedStatusCodes
        )
    }

    private func sendBookingRequest<Response: Decodable>(
        path: String,
        queryItems: [URLQueryItem] = [],
        method: String,
        bodyData: Data? = nil,
        bearerToken: String,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        guard let endpointURL = makeEndpointURL(path: path, queryItems: queryItems) else {
            throw BookingError.invalidResponse
        }

        var request = URLRequest(url: endpointURL)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        // Native clients authenticate strictly via Bearer tokens, never URLSession cookies.
        request.httpShouldHandleCookies = false

        if let bodyData {
            request.httpBody = bodyData
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }

        let trimmedToken = bearerToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedToken.isEmpty else {
            throw BookingError.unauthorized
        }
        guard !trimmedToken.contains("\r"), !trimmedToken.contains("\n") else {
            throw BookingError.invalidResponse
        }
        request.setValue("Bearer \(trimmedToken)", forHTTPHeaderField: "Authorization")

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await dataLoader(request)
        } catch is CancellationError {
            throw CancellationError()
        } catch let urlError as URLError where urlError.code == .cancelled {
            throw CancellationError()
        } catch {
            throw BookingError.networkUnavailable
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw BookingError.invalidResponse
        }

        let decoder = JSONDecoder()

        if expectedStatusCodes.contains(httpResponse.statusCode) {
            guard let decoded = try? decoder.decode(Response.self, from: data) else {
                throw BookingError.invalidResponse
            }
            return decoded
        }

        let envelope = try? decoder.decode(AuthErrorEnvelope.self, from: data)
        let validEnvelope = envelope.flatMap { decoded -> AuthErrorEnvelope? in
            decoded.error.code.isEmpty || decoded.error.message.isEmpty ? nil : decoded
        }

        switch httpResponse.statusCode {
        case 401:
            throw BookingError.unauthorized
        case 403:
            throw BookingError.forbidden(
                message: validEnvelope?.error.message
                    ?? "You do not have permission to perform this action."
            )
        case 404:
            throw BookingError.notFound
        case 409:
            let unavailableDates = Self.extractUnavailableDates(
                details: validEnvelope?.error.details
            )
            let conflictCode = validEnvelope?.error.code ?? "BOOKING_DATES_UNAVAILABLE"
            let fallbackMessage = BookingError.conflict(
                message: "",
                unavailableDates: unavailableDates,
                code: conflictCode
            ).userMessage
            throw BookingError.conflict(
                message: validEnvelope?.error.message ?? fallbackMessage,
                unavailableDates: unavailableDates,
                code: conflictCode
            )
        default:
            if let validEnvelope {
                let fieldErrors = Self.extractFieldErrors(
                    details: validEnvelope.error.details,
                    fallbackMessage: validEnvelope.error.message
                )
                throw BookingError.serverError(
                    statusCode: httpResponse.statusCode,
                    code: validEnvelope.error.code,
                    message: validEnvelope.error.message,
                    fieldErrors: fieldErrors
                )
            }
            throw BookingError.invalidResponse
        }
    }

    private func sendListingRequest<Body: Encodable, Response: Decodable>(
        path: String,
        method: String,
        body: Body,
        bearerToken: String? = nil,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        let encodedBody: Data
        do {
            encodedBody = try JSONEncoder().encode(body)
        } catch {
            throw ListingError.invalidResponse
        }

        return try await sendListingRequest(
            path: path,
            method: method,
            bodyData: encodedBody,
            bearerToken: bearerToken,
            expectedStatusCodes: expectedStatusCodes
        )
    }

    private func sendListingRequest<Response: Decodable>(
        path: String,
        method: String,
        bodyData: Data? = nil,
        contentType: String = "application/json",
        bearerToken: String? = nil,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        guard let endpointURL = makeEndpointURL(path: path) else {
            throw ListingError.invalidResponse
        }

        var request = URLRequest(url: endpointURL)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        // Native clients authenticate strictly via Bearer tokens, never URLSession cookies.
        request.httpShouldHandleCookies = false

        if let bodyData {
            request.httpBody = bodyData
            request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        }

        if let bearerToken {
            let trimmedToken = bearerToken.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmedToken.isEmpty,
                !trimmedToken.contains("\r"),
                !trimmedToken.contains("\n")
            else {
                throw ListingError.invalidResponse
            }
            request.setValue("Bearer \(trimmedToken)", forHTTPHeaderField: "Authorization")
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await dataLoader(request)
        } catch is CancellationError {
            throw CancellationError()
        } catch let urlError as URLError where urlError.code == .cancelled {
            throw CancellationError()
        } catch {
            throw ListingError.networkUnavailable
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw ListingError.invalidResponse
        }

        let decoder = JSONDecoder()

        if expectedStatusCodes.contains(httpResponse.statusCode) {
            guard let decoded = try? decoder.decode(Response.self, from: data) else {
                throw ListingError.invalidResponse
            }
            return decoded
        }

        if let envelope = try? decoder.decode(AuthErrorEnvelope.self, from: data),
            !envelope.error.code.isEmpty,
            !envelope.error.message.isEmpty
        {
            let fieldErrors = Self.extractFieldErrors(
                details: envelope.error.details,
                fallbackMessage: envelope.error.message
            )
            let missingFields = Self.extractMissingFields(details: envelope.error.details)
            throw ListingError.serverError(
                statusCode: httpResponse.statusCode,
                code: envelope.error.code,
                message: envelope.error.message,
                fieldErrors: fieldErrors,
                missingFields: missingFields
            )
        }

        throw ListingError.invalidResponse
    }

    private func sendAuthRequest<Body: Encodable, Response: Decodable>(
        path: String,
        method: String,
        body: Body,
        bearerToken: String? = nil,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        let encodedBody: Data
        do {
            encodedBody = try JSONEncoder().encode(body)
        } catch {
            throw AuthError.invalidResponse
        }

        return try await sendAuthRequest(
            path: path,
            method: method,
            bodyData: encodedBody,
            bearerToken: bearerToken,
            expectedStatusCodes: expectedStatusCodes
        )
    }

    private func sendAuthRequest<Response: Decodable>(
        path: String,
        method: String,
        bodyData: Data? = nil,
        contentType: String = "application/json",
        bearerToken: String? = nil,
        expectedStatusCodes: Set<Int>
    ) async throws -> Response {
        guard let endpointURL = makeEndpointURL(path: path) else {
            throw AuthError.invalidResponse
        }

        var request = URLRequest(url: endpointURL)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        // Native clients authenticate strictly via Bearer tokens, never URLSession cookies.
        request.httpShouldHandleCookies = false

        if let bodyData {
            request.httpBody = bodyData
            request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        }

        if let bearerToken {
            let trimmedToken = bearerToken.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmedToken.isEmpty,
                !trimmedToken.contains("\r"),
                !trimmedToken.contains("\n")
            else {
                throw AuthError.invalidResponse
            }
            request.setValue("Bearer \(trimmedToken)", forHTTPHeaderField: "Authorization")
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await dataLoader(request)
        } catch is CancellationError {
            throw CancellationError()
        } catch let urlError as URLError where urlError.code == .cancelled {
            throw CancellationError()
        } catch {
            throw AuthError.networkUnavailable
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw AuthError.invalidResponse
        }

        let decoder = JSONDecoder()

        if expectedStatusCodes.contains(httpResponse.statusCode) {
            guard let decoded = try? decoder.decode(Response.self, from: data) else {
                throw AuthError.invalidResponse
            }
            return decoded
        }

        if let envelope = try? decoder.decode(AuthErrorEnvelope.self, from: data),
            !envelope.error.code.isEmpty,
            !envelope.error.message.isEmpty
        {
            let fieldErrors = Self.extractFieldErrors(
                details: envelope.error.details,
                fallbackMessage: envelope.error.message
            )
            throw AuthError.serverError(
                statusCode: httpResponse.statusCode,
                code: envelope.error.code,
                message: envelope.error.message,
                fieldErrors: fieldErrors
            )
        }

        throw AuthError.invalidResponse
    }

    private func makeEndpointURL(
        path: String,
        queryItems: [URLQueryItem] = []
    ) -> URL? {
        guard var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false),
            let scheme = components.scheme?.lowercased(),
            scheme == "http" || scheme == "https",
            let host = components.host,
            !host.isEmpty
        else {
            return nil
        }

        let cleanedBasePath = Self.trimTrailingSlashes(components.path)
        let normalizedPath = path.hasPrefix("/") ? path : "/\(path)"
        components.path = "\(cleanedBasePath)\(normalizedPath)"
        components.queryItems = queryItems.isEmpty ? nil : queryItems
        components.fragment = nil
        return components.url
    }

    private static func extractFieldErrors(
        details: AuthErrorDetails?,
        fallbackMessage: String
    ) -> [String: String] {
        guard let details else {
            return [:]
        }

        var fieldErrors: [String: String] = [:]

        if let issues = details.issues {
            for issue in issues {
                let key = issue.path.trimmingCharacters(in: .whitespacesAndNewlines)
                if !key.isEmpty, fieldErrors[key] == nil, !issue.message.isEmpty {
                    fieldErrors[key] = issue.message
                }
            }
        }

        if let field = details.field {
            let key = field.trimmingCharacters(in: .whitespacesAndNewlines)
            if !key.isEmpty, fieldErrors[key] == nil {
                fieldErrors[key] = fallbackMessage
            }
        }

        return fieldErrors
    }

    private static func extractMissingFields(details: AuthErrorDetails?) -> [String] {
        guard let rawFields = details?.missingFields else {
            return []
        }

        var seen: Set<String> = []
        var result: [String] = []
        for field in rawFields {
            let trimmed = field.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty, seen.insert(trimmed).inserted {
                result.append(trimmed)
            }
        }
        return result
    }

    private static func extractConflictingDates(details: AuthErrorDetails?) -> [String] {
        guard let rawDates = details?.conflictingDates else {
            return []
        }

        var seen: Set<String> = []
        var result: [String] = []
        for date in rawDates {
            let trimmed = date.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty, seen.insert(trimmed).inserted {
                result.append(trimmed)
            }
        }
        return result
    }

    private static func extractUnavailableDates(details: AuthErrorDetails?) -> [String] {
        guard let rawDates = details?.unavailableDates else {
            return []
        }

        var seen: Set<String> = []
        var result: [String] = []
        for date in rawDates {
            let trimmed = date.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty, seen.insert(trimmed).inserted {
                result.append(trimmed)
            }
        }
        return result
    }

    private static func sanitizePathIdentifier(_ rawID: String) -> String? {
        let trimmed = rawID.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
            trimmed.unicodeScalars.allSatisfy({ scalar in
                switch scalar.value {
                case 0x30...0x39, 0x41...0x5A, 0x61...0x7A, 0x2D, 0x5F:
                    true
                default:
                    false
                }
            })
        else {
            return nil
        }
        return trimmed
    }

    private static func validatePathIdentifier(_ rawID: String) throws -> String {
        guard let sanitized = sanitizePathIdentifier(rawID) else {
            throw ListingError.invalidResponse
        }
        return sanitized
    }

    private static func trimTrailingSlashes(_ path: String) -> String {
        var result = path
        while result.hasSuffix("/") {
            result.removeLast()
        }
        return result
    }

    private static func makeMultipartFileBody(
        fieldName: String,
        data: Data,
        filename: String,
        mimeType: String,
        fallbackStem: String,
        boundary: String
    ) -> Data? {
        let trimmedMimeType =
            mimeType
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        guard !trimmedMimeType.isEmpty,
            !trimmedMimeType.contains("\r"),
            !trimmedMimeType.contains("\n"),
            !trimmedMimeType.contains("\0")
        else {
            return nil
        }

        let safeFilename = sanitizeMultipartFilename(
            filename,
            mimeType: trimmedMimeType,
            fallbackStem: fallbackStem
        )

        var body = Data()
        body.append(Data("--\(boundary)\r\n".utf8))
        body.append(
            Data(
                "Content-Disposition: form-data; name=\"\(fieldName)\"; filename=\"\(safeFilename)\"\r\n"
                    .utf8
            )
        )
        body.append(Data("Content-Type: \(trimmedMimeType)\r\n\r\n".utf8))
        body.append(data)
        body.append(Data("\r\n--\(boundary)--\r\n".utf8))
        return body
    }

    private static func sanitizeMultipartFilename(
        _ rawFilename: String,
        mimeType: String,
        fallbackStem: String
    ) -> String {
        let disallowedCharacters: Set<Character> = ["\r", "\n", "\"", "\0", "/", "\\"]
        let cleaned = String(
            rawFilename
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .filter { !disallowedCharacters.contains($0) }
        )

        if !cleaned.isEmpty {
            return cleaned
        }

        switch mimeType.lowercased() {
        case "image/png":
            return "\(fallbackStem).png"
        case "image/webp":
            return "\(fallbackStem).webp"
        default:
            return "\(fallbackStem).jpg"
        }
    }

    private static func isSafeUploadSegment(_ segment: Substring) -> Bool {
        guard !segment.isEmpty, segment != ".", segment != ".." else {
            return false
        }

        return segment.unicodeScalars.allSatisfy { scalar in
            switch scalar.value {
            case 0x30...0x39, 0x41...0x5A, 0x61...0x7A, 0x2E, 0x5F, 0x2D:
                true
            default:
                false
            }
        }
    }
}
