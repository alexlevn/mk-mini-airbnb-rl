import Foundation
import Observation

@MainActor
@Observable
public final class BookingRequestViewModel {
    public static let maxGuestNoteLength = CreateBookingPayload.maxGuestNoteLength

    public var guestNoteInput = ""
    public private(set) var isSubmitting = false
    public private(set) var validationError: String?
    public private(set) var submitError: String?
    public private(set) var isNetworkError = false
    public private(set) var unavailableDates: [String] = []
    public private(set) var createdBooking: GuestBookingDetail?

    public var canRetry: Bool {
        submitError != nil && lastPayload != nil && !isSubmitting
    }

    private let repository: any BookingRepository
    private var lastPayload: CreateBookingPayload?

    public init(repository: any BookingRepository) {
        self.repository = repository
    }

    public func clearErrors() {
        validationError = nil
        submitError = nil
        isNetworkError = false
        unavailableDates = []
    }

    public func resetCreatedBooking() {
        createdBooking = nil
    }

    public func submit(
        listingID: String,
        checkIn: String,
        checkOut: String,
        guestsCount: Int
    ) async {
        // Prevent duplicate booking requests while a submission is already in flight.
        guard !isSubmitting else {
            return
        }

        switch validateInputs(
            listingID: listingID,
            checkIn: checkIn,
            checkOut: checkOut,
            guestsCount: guestsCount
        ) {
        case .failure(let message):
            validationError = message
            submitError = nil
            isNetworkError = false
            unavailableDates = []
            lastPayload = nil
            return
        case .success(let payload):
            await executeSubmit(payload)
        }
    }

    public func retryLastAction() async {
        guard !isSubmitting, let payload = lastPayload else {
            return
        }
        await executeSubmit(payload)
    }

    private enum ValidationResult {
        case success(CreateBookingPayload)
        case failure(String)
    }

    private func validateInputs(
        listingID: String,
        checkIn: String,
        checkOut: String,
        guestsCount: Int
    ) -> ValidationResult {
        let trimmedListingID = listingID.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedListingID.isEmpty else {
            return .failure("Stay identifier is missing.")
        }

        let trimmedCheckIn = checkIn.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedCheckOut = checkOut.trimmingCharacters(in: .whitespacesAndNewlines)

        if trimmedCheckIn.isEmpty || trimmedCheckOut.isEmpty {
            return .failure("Enter both check-in and check-out dates.")
        }

        guard CalendarMonthMath.isValidIsoDate(trimmedCheckIn) else {
            return .failure("Check-in date must be a valid date (YYYY-MM-DD).")
        }

        guard CalendarMonthMath.isValidIsoDate(trimmedCheckOut) else {
            return .failure("Check-out date must be a valid date (YYYY-MM-DD).")
        }

        guard
            let nights = StayQuoteCalculator.diffNights(
                checkIn: trimmedCheckIn,
                checkOut: trimmedCheckOut
            )
        else {
            return .failure("Check-out date must be after check-in date.")
        }

        if nights > StayQuoteCalculator.maxStayNights {
            return .failure(
                "Stay length cannot exceed \(StayQuoteCalculator.maxStayNights) nights."
            )
        }

        if guestsCount < StayQuoteCalculator.minGuests
            || guestsCount > StayQuoteCalculator.maxGuests
        {
            return .failure(
                "Guests must be between \(StayQuoteCalculator.minGuests) and \(StayQuoteCalculator.maxGuests)."
            )
        }

        let trimmedNote = guestNoteInput.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedNote.contains("\0") {
            return .failure("Guest note contains unsupported characters.")
        }

        if trimmedNote.count > Self.maxGuestNoteLength {
            return .failure(
                "Guest note must be \(Self.maxGuestNoteLength) characters or fewer."
            )
        }

        return .success(
            CreateBookingPayload(
                listingID: trimmedListingID,
                checkIn: trimmedCheckIn,
                checkOut: trimmedCheckOut,
                guestsCount: guestsCount,
                guestNote: trimmedNote.isEmpty ? nil : trimmedNote
            )
        )
    }

    private func executeSubmit(_ payload: CreateBookingPayload) async {
        isSubmitting = true
        validationError = nil
        submitError = nil
        isNetworkError = false
        unavailableDates = []
        createdBooking = nil
        lastPayload = payload

        defer {
            isSubmitting = false
        }

        do {
            let booking = try await repository.createBookingRequest(payload)
            createdBooking = booking
            lastPayload = nil
            submitError = nil
            isNetworkError = false
            unavailableDates = []
        } catch is CancellationError {
            lastPayload = nil
            return
        } catch let error as BookingError {
            applyError(error)
        } catch {
            submitError = BookingError.invalidResponse.userMessage
            isNetworkError = false
            unavailableDates = []
        }
    }

    private func applyError(_ error: BookingError) {
        switch error {
        case .networkUnavailable:
            submitError = error.userMessage
            isNetworkError = true
            unavailableDates = []
        case .unauthorized, .forbidden, .notFound:
            submitError = error.userMessage
            isNetworkError = false
            unavailableDates = []
            lastPayload = nil
        case .conflict(_, let dates, _):
            submitError = error.userMessage
            isNetworkError = false
            unavailableDates = dates
            lastPayload = nil
        case .serverError(let statusCode, _, _, _):
            submitError = error.userMessage
            isNetworkError = false
            unavailableDates = []
            if statusCode < 500 {
                lastPayload = nil
            }
        case .invalidResponse:
            submitError = error.userMessage
            isNetworkError = false
            unavailableDates = []
        }
    }
}
