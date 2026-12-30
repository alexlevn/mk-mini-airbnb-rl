import Foundation
import Observation

@MainActor
@Observable
public final class TripsViewModel {
    public private(set) var trips: [GuestBookingSummary] = []
    public private(set) var isLoading = false
    public private(set) var hasLoaded = false
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false

    public var canRetry: Bool {
        bannerError != nil && !isLoading
    }

    private let repository: any BookingRepository
    private var latestRequestID = 0

    public init(repository: any BookingRepository) {
        self.repository = repository
    }

    public func resolveMediaURL(path: String?) -> URL? {
        repository.resolveMediaURL(path: path)
    }

    public func clearError() {
        bannerError = nil
        isNetworkError = false
    }

    public func loadInitialIfNeeded() async {
        guard !hasLoaded, !isLoading else {
            return
        }
        await loadTrips()
    }

    public func refresh() async {
        await loadTrips()
    }

    public func retry() async {
        guard !isLoading else {
            return
        }
        await loadTrips()
    }

    public func prependOrUpdate(from detail: GuestBookingDetail) {
        let summary = detail.summary
        if let existingIndex = trips.firstIndex(where: { $0.id == summary.id }) {
            trips[existingIndex] = summary
        } else {
            trips.insert(summary, at: 0)
        }
    }

    private func loadTrips() async {
        latestRequestID += 1
        let requestID = latestRequestID

        isLoading = true
        bannerError = nil
        isNetworkError = false

        defer {
            if latestRequestID == requestID {
                isLoading = false
            }
        }

        do {
            let fetchedTrips = try await repository.fetchGuestTrips()
            guard latestRequestID == requestID else {
                return
            }
            trips = fetchedTrips
            hasLoaded = true
            bannerError = nil
            isNetworkError = false
        } catch is CancellationError {
            return
        } catch let error as BookingError {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = error.userMessage
            isNetworkError = error.isNetworkError
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = BookingError.invalidResponse.userMessage
            isNetworkError = false
        }
    }
}

@MainActor
@Observable
public final class TripDetailViewModel {
    public let bookingID: String

    public private(set) var booking: GuestBookingDetail?
    public private(set) var isLoading = false
    public private(set) var hasLoaded: Bool
    public private(set) var isNotFound = false
    public private(set) var isForbidden = false
    public private(set) var bannerError: String?
    public private(set) var isNetworkError = false

    public var canRetry: Bool {
        bannerError != nil && !isNotFound && !isForbidden && !isLoading
    }

    private let repository: any BookingRepository
    private var latestRequestID = 0

    public init(
        bookingID: String,
        repository: any BookingRepository,
        initialBooking: GuestBookingDetail? = nil
    ) {
        self.bookingID = bookingID
        self.repository = repository
        let matchingInitialBooking = initialBooking?.id == bookingID ? initialBooking : nil
        self.booking = matchingInitialBooking
        self.hasLoaded = matchingInitialBooking != nil
    }

    public func resolveMediaURL(path: String?) -> URL? {
        repository.resolveMediaURL(path: path)
    }

    public func clearError() {
        bannerError = nil
        isNetworkError = false
    }

    public func loadIfNeeded() async {
        guard !hasLoaded, !isLoading else {
            return
        }
        await loadDetail()
    }

    public func refresh() async {
        await loadDetail()
    }

    public func retry() async {
        guard !isLoading else {
            return
        }
        await loadDetail()
    }

    private func loadDetail() async {
        latestRequestID += 1
        let requestID = latestRequestID

        isLoading = true
        bannerError = nil
        isNetworkError = false
        isNotFound = false
        isForbidden = false

        defer {
            if latestRequestID == requestID {
                isLoading = false
            }
        }

        do {
            let fetched = try await repository.fetchGuestBookingDetail(id: bookingID)
            guard latestRequestID == requestID else {
                return
            }
            booking = fetched
            hasLoaded = true
            isNotFound = false
            isForbidden = false
            bannerError = nil
            isNetworkError = false
        } catch is CancellationError {
            return
        } catch let error as BookingError {
            guard latestRequestID == requestID else {
                return
            }
            applyError(error)
        } catch {
            guard latestRequestID == requestID else {
                return
            }
            bannerError = BookingError.invalidResponse.userMessage
            isNetworkError = false
            isNotFound = false
            isForbidden = false
        }
    }

    private func applyError(_ error: BookingError) {
        switch error {
        case .networkUnavailable:
            bannerError = error.userMessage
            isNetworkError = true
            isNotFound = false
            isForbidden = false
        case .notFound:
            booking = nil
            bannerError = error.userMessage
            isNetworkError = false
            isNotFound = true
            isForbidden = false
        case .forbidden:
            booking = nil
            bannerError = error.userMessage
            isNetworkError = false
            isNotFound = false
            isForbidden = true
        case .unauthorized, .conflict, .serverError, .invalidResponse:
            bannerError = error.userMessage
            isNetworkError = false
            isNotFound = false
            isForbidden = false
        }
    }
}
