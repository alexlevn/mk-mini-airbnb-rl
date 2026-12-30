import Foundation
import MiniAirbnbCore
import Testing

private let sampleCalendarListingID = "11111111-1111-4111-8111-111111111111"

private func makeSampleCalendarBaseURL() throws -> URL {
    try #require(URL(string: "http://127.0.0.1:23313"))
}

private func makeCalendarHTTPResponse(url: URL, statusCode: Int) throws -> HTTPURLResponse {
    try #require(
        HTTPURLResponse(
            url: url,
            statusCode: statusCode,
            httpVersion: nil,
            headerFields: ["Content-Type": "application/json"]
        )
    )
}

private func makeMonthDays(
    month: String,
    dayCount: Int,
    blocked: [String: String?] = [:],
    confirmed: Set<String> = []
) -> [CalendarDay] {
    (1...dayCount).map { dayNumber in
        let dayString = dayNumber < 10 ? "0\(dayNumber)" : "\(dayNumber)"
        let isoDate = "\(month)-\(dayString)"
        if confirmed.contains(isoDate) {
            return CalendarDay(date: isoDate, status: .confirmed, reason: nil)
        }
        if let reason = blocked[isoDate] {
            return CalendarDay(date: isoDate, status: .blocked, reason: reason)
        }
        return CalendarDay(date: isoDate, status: .available, reason: nil)
    }
}

private actor FakeCalendarRepository: CalendarRepository {
    struct BlockCall: Equatable, Sendable {
        let listingID: String
        let startDate: String
        let endDate: String
        let reason: String?
    }

    struct UnblockCall: Equatable, Sendable {
        let listingID: String
        let startDate: String
        let endDate: String
    }

    var fetchResponses: [Result<HostCalendarMonthResponse, Error>] = []
    var blockResponses: [Result<BlockDatesResponse, Error>] = []
    var unblockResponses: [Result<UnblockDatesResponse, Error>] = []

    private(set) var requestedMonths: [String?] = []
    private(set) var blockCalls: [BlockCall] = []
    private(set) var unblockCalls: [UnblockCall] = []

    func enqueueFetch(_ result: Result<HostCalendarMonthResponse, Error>) {
        fetchResponses.append(result)
    }

    func enqueueBlock(_ result: Result<BlockDatesResponse, Error>) {
        blockResponses.append(result)
    }

    func enqueueUnblock(_ result: Result<UnblockDatesResponse, Error>) {
        unblockResponses.append(result)
    }

    func fetchHostListingCalendar(
        listingID: String,
        month: String?
    ) async throws -> HostCalendarMonthResponse {
        requestedMonths.append(month)
        guard !fetchResponses.isEmpty else {
            throw CalendarError.invalidResponse
        }
        return try fetchResponses.removeFirst().get()
    }

    func blockHostListingDates(
        listingID: String,
        startDate: String,
        endDate: String,
        reason: String?
    ) async throws -> BlockDatesResponse {
        blockCalls.append(
            BlockCall(
                listingID: listingID,
                startDate: startDate,
                endDate: endDate,
                reason: reason
            )
        )
        guard !blockResponses.isEmpty else {
            throw CalendarError.invalidResponse
        }
        return try blockResponses.removeFirst().get()
    }

    func unblockHostListingDates(
        listingID: String,
        startDate: String,
        endDate: String
    ) async throws -> UnblockDatesResponse {
        unblockCalls.append(
            UnblockCall(
                listingID: listingID,
                startDate: startDate,
                endDate: endDate
            )
        )
        guard !unblockResponses.isEmpty else {
            throw CalendarError.invalidResponse
        }
        return try unblockResponses.removeFirst().get()
    }
}

private struct StaticCalendarTokenStore: TokenStore {
    let token: String?

    func readToken() -> String? { token }
    func writeToken(_ token: String) throws {}
    func clearToken() throws {}
}

// MARK: - DTO & APIClient Contract Tests

@Suite("Calendar DTO and APIClient contract")
struct CalendarAPIClientTests {
    @Test("decodes HostCalendarMonthResponse, BlockDatesResponse, and UnblockDatesResponse")
    func decodesOpenAPICalendarResponses() throws {
        let monthJSON = """
            {
              "listing_id": "\(sampleCalendarListingID)",
              "month": "2027-05",
              "days": [
                { "date": "2027-05-01", "status": "available", "reason": null },
                { "date": "2027-05-02", "status": "blocked", "reason": "Owner maintenance" },
                { "date": "2027-05-03", "status": "confirmed", "reason": null }
              ]
            }
            """
        let decodedMonth = try JSONDecoder().decode(
            HostCalendarMonthResponse.self,
            from: Data(monthJSON.utf8)
        )
        #expect(decodedMonth.listingID == sampleCalendarListingID)
        #expect(decodedMonth.month == "2027-05")
        #expect(decodedMonth.days.count == 3)
        #expect(decodedMonth.days[0].status == .available)
        #expect(decodedMonth.days[1].status == .blocked)
        #expect(decodedMonth.days[1].reason == "Owner maintenance")
        #expect(decodedMonth.days[2].status == .confirmed)

        let blockJSON = """
            {
              "listing_id": "\(sampleCalendarListingID)",
              "blocked_dates": [
                {
                  "id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                  "listing_id": "\(sampleCalendarListingID)",
                  "blocked_date": "2027-05-20",
                  "reason": "Painting",
                  "created_at": "2027-05-01T10:00:00.000Z"
                }
              ]
            }
            """
        let decodedBlock = try JSONDecoder().decode(
            BlockDatesResponse.self,
            from: Data(blockJSON.utf8)
        )
        #expect(decodedBlock.listingID == sampleCalendarListingID)
        #expect(decodedBlock.blockedDates.count == 1)
        #expect(decodedBlock.blockedDates[0].blockedDate == "2027-05-20")
        #expect(decodedBlock.blockedDates[0].reason == "Painting")

        let unblockJSON = """
            {
              "listing_id": "\(sampleCalendarListingID)",
              "unblocked_dates": ["2027-05-20", "2027-05-21"]
            }
            """
        let decodedUnblock = try JSONDecoder().decode(
            UnblockDatesResponse.self,
            from: Data(unblockJSON.utf8)
        )
        #expect(decodedUnblock.listingID == sampleCalendarListingID)
        #expect(decodedUnblock.unblockedDates == ["2027-05-20", "2027-05-21"])
    }

    @Test("encodes BlockDatesPayload with snake_case keys and explicit null reason")
    func encodesBlockDatesPayload() throws {
        let withReason = BlockDatesPayload(
            startDate: "2027-05-20",
            endDate: "2027-05-21",
            reason: "Owner stay"
        )
        let dataWithReason = try JSONEncoder().encode(withReason)
        let objectWithReason = try #require(
            try JSONSerialization.jsonObject(with: dataWithReason) as? [String: Any]
        )
        #expect(objectWithReason["start_date"] as? String == "2027-05-20")
        #expect(objectWithReason["end_date"] as? String == "2027-05-21")
        #expect(objectWithReason["reason"] as? String == "Owner stay")

        let withoutReason = BlockDatesPayload(
            startDate: "2027-05-22",
            endDate: "2027-05-22",
            reason: nil
        )
        let dataWithoutReason = try JSONEncoder().encode(withoutReason)
        let objectWithoutReason = try #require(
            try JSONSerialization.jsonObject(with: dataWithoutReason) as? [String: Any]
        )
        #expect(objectWithoutReason["start_date"] as? String == "2027-05-22")
        #expect(objectWithoutReason["end_date"] as? String == "2027-05-22")
        #expect(objectWithoutReason["reason"] is NSNull)
    }

    @Test("APIClient sends Bearer auth, query parameters, and decodes 409 conflicting_dates")
    func apiClientCalendarRequestsAndConflictDecoding() async throws {
        actor RequestRecorder {
            var requests: [URLRequest] = []
            func record(_ request: URLRequest) { requests.append(request) }
        }
        let recorder = RequestRecorder()

        let baseURL = try makeSampleCalendarBaseURL()
        let client = APIClient(baseURL: baseURL) { request in
            await recorder.record(request)
            let url = try #require(request.url)

            if request.httpMethod == "GET" {
                let body = """
                    {
                      "listing_id": "\(sampleCalendarListingID)",
                      "month": "2027-05",
                      "days": [
                        { "date": "2027-05-01", "status": "available", "reason": null }
                      ]
                    }
                    """
                return (Data(body.utf8), try makeCalendarHTTPResponse(url: url, statusCode: 200))
            }

            if request.httpMethod == "POST" {
                let body = """
                    {
                      "error": {
                        "code": "CALENDAR_DATE_CONFIRMED",
                        "message": "Cannot block dates that already have a confirmed booking.",
                        "details": {
                          "conflicting_dates": ["2027-05-24", "2027-05-25"]
                        }
                      }
                    }
                    """
                return (Data(body.utf8), try makeCalendarHTTPResponse(url: url, statusCode: 409))
            }

            let body = """
                {
                  "listing_id": "\(sampleCalendarListingID)",
                  "unblocked_dates": ["2027-05-20"]
                }
                """
            return (Data(body.utf8), try makeCalendarHTTPResponse(url: url, statusCode: 200))
        }

        let monthResponse = try await client.fetchHostListingCalendar(
            listingID: sampleCalendarListingID,
            month: "2027-05",
            bearerToken: "test-token"
        )
        #expect(monthResponse.month == "2027-05")

        do {
            _ = try await client.blockHostListingDates(
                listingID: sampleCalendarListingID,
                payload: BlockDatesPayload(
                    startDate: "2027-05-23",
                    endDate: "2027-05-25",
                    reason: "Maintenance"
                ),
                bearerToken: "test-token"
            )
            Issue.record("Expected CalendarError.serverError 409 to be thrown")
        } catch let error as CalendarError {
            #expect(error.statusCode == 409)
            #expect(error.errorCode == "CALENDAR_DATE_CONFIRMED")
            #expect(error.isConflictError)
            #expect(error.conflictingDates == ["2027-05-24", "2027-05-25"])
        }

        let unblockResponse = try await client.unblockHostListingDates(
            listingID: sampleCalendarListingID,
            startDate: "2027-05-20",
            endDate: "2027-05-20",
            bearerToken: "test-token"
        )
        #expect(unblockResponse.unblockedDates == ["2027-05-20"])

        let recorded = await recorder.requests
        #expect(recorded.count == 3)
        #expect(recorded[0].value(forHTTPHeaderField: "Authorization") == "Bearer test-token")
        #expect(
            recorded[0].url?.absoluteString
                == "http://127.0.0.1:23313/api/v1/host/listings/\(sampleCalendarListingID)/calendar?month=2027-05"
        )
        #expect(
            recorded[2].url?.absoluteString
                == "http://127.0.0.1:23313/api/v1/host/listings/\(sampleCalendarListingID)/calendar/blocked-dates?start_date=2027-05-20&end_date=2027-05-20"
        )
    }

    @Test("RemoteCalendarRepository returns 401 when bearer token is missing")
    func remoteCalendarRepositoryMissingTokenReturns401() async throws {
        let baseURL = try makeSampleCalendarBaseURL()
        let client = APIClient(baseURL: baseURL) { _ in
            Issue.record("Network should not be called without a token")
            throw CalendarError.invalidResponse
        }
        let store = StaticCalendarTokenStore(token: nil)
        let repository = RemoteCalendarRepository(apiClient: client, tokenStore: store)

        do {
            _ = try await repository.fetchHostListingCalendar(
                listingID: sampleCalendarListingID,
                month: "2027-05"
            )
            Issue.record("Expected 401 UNAUTHORIZED")
        } catch let error as CalendarError {
            #expect(error.statusCode == 401)
            #expect(error.errorCode == "UNAUTHORIZED")
        } catch {
            Issue.record("Unexpected error: \(error)")
        }
    }
}

// MARK: - CalendarMonthMath Tests

@Suite("CalendarMonthMath pure UTC helpers")
struct CalendarMonthMathTests {
    @Test("shifts months cleanly across year boundaries")
    func shiftsMonthsAcrossYears() {
        #expect(CalendarMonthMath.shiftMonth("2027-12", by: 1) == "2028-01")
        #expect(CalendarMonthMath.shiftMonth("2027-01", by: -1) == "2026-12")
        #expect(CalendarMonthMath.shiftMonth("2027-05", by: 0) == "2027-05")
        #expect(CalendarMonthMath.shiftMonth("2027-13", by: 1) == nil)
        #expect(CalendarMonthMath.shiftMonth("0099-05", by: 1) == nil)
    }

    @Test("formats month display title in en_US GMT")
    func formatsMonthDisplayTitle() {
        #expect(CalendarMonthMath.monthDisplayTitle("2027-05") == "May 2027")
        #expect(CalendarMonthMath.monthDisplayTitle("2028-02") == "February 2028")
        #expect(CalendarMonthMath.monthDisplayTitle("invalid") == "invalid")
    }

    @Test("builds 7-column grid for leap year 2028-02 and non-leap year 2027-02")
    func buildsSevenColumnMonthGrids() {
        // 2028-02-01 is Tuesday (2 leading blanks), 29 days, 4 trailing blanks -> 35 cells.
        let leapDays = makeMonthDays(month: "2028-02", dayCount: 29)
        let leapCells = CalendarMonthMath.calendarGridCells(month: "2028-02", days: leapDays)
        #expect(leapCells.count == 35)
        #expect(leapCells.count % 7 == 0)
        #expect(leapCells[0].day == nil)
        #expect(leapCells[1].day == nil)
        #expect(leapCells[2].day?.date == "2028-02-01")
        #expect(leapCells[30].day?.date == "2028-02-29")
        #expect(leapCells[31].day == nil)

        // 2027-02-01 is Monday (1 leading blank), 28 days, 6 trailing blanks -> 35 cells.
        let commonDays = makeMonthDays(month: "2027-02", dayCount: 28)
        let commonCells = CalendarMonthMath.calendarGridCells(month: "2027-02", days: commonDays)
        #expect(commonCells.count == 35)
        #expect(commonCells.count % 7 == 0)
        #expect(commonCells[0].day == nil)
        #expect(commonCells[1].day?.date == "2027-02-01")
        #expect(commonCells[28].day?.date == "2027-02-28")
        #expect(commonCells[29].day == nil)
    }

    @Test("validates reversed ranges, invalid calendar dates, span > 366, and reason > 200")
    func validatesRangesAndReasons() {
        #expect(
            CalendarMonthMath.validateRange(
                startDate: "2027-05-10",
                endDate: "2027-05-10",
                reason: "Maintenance"
            ) == nil
        )
        #expect(
            CalendarMonthMath.validateRange(
                startDate: "2027-05-15",
                endDate: "2027-05-10",
                reason: nil
            ) != nil
        )
        #expect(
            CalendarMonthMath.validateRange(
                startDate: "2027-02-29",
                endDate: "2027-03-01",
                reason: nil
            ) != nil
        )
        #expect(
            CalendarMonthMath.validateRange(
                startDate: "2027-01-01",
                endDate: "2028-01-02",
                reason: nil
            ) != nil
        )
        let longReason = String(repeating: "a", count: 201)
        #expect(
            CalendarMonthMath.validateRange(
                startDate: "2027-05-10",
                endDate: "2027-05-12",
                reason: longReason
            ) != nil
        )
        #expect(CalendarMonthMath.dayNumber(from: "2027-05-09") == 9)
        #expect(CalendarMonthMath.dayNumber(from: "2027-02-29") == nil)
    }
}

// MARK: - HostCalendarViewModel Tests

@Suite("HostCalendarViewModel behaviour")
@MainActor
struct HostCalendarViewModelTests {
    @Test("loads initial month and navigates to previous and next months")
    func loadsMonthAndNavigates() async {
        let repository = FakeCalendarRepository()
        let mayDays = makeMonthDays(month: "2027-05", dayCount: 31)
        let juneDays = makeMonthDays(month: "2027-06", dayCount: 30)
        let aprilDays = makeMonthDays(month: "2027-04", dayCount: 30)

        await repository.enqueueFetch(
            .success(
                HostCalendarMonthResponse(
                    listingID: sampleCalendarListingID,
                    month: "2027-05",
                    days: mayDays
                )
            )
        )
        await repository.enqueueFetch(
            .success(
                HostCalendarMonthResponse(
                    listingID: sampleCalendarListingID,
                    month: "2027-06",
                    days: juneDays
                )
            )
        )
        await repository.enqueueFetch(
            .success(
                HostCalendarMonthResponse(
                    listingID: sampleCalendarListingID,
                    month: "2027-05",
                    days: mayDays
                )
            )
        )
        await repository.enqueueFetch(
            .success(
                HostCalendarMonthResponse(
                    listingID: sampleCalendarListingID,
                    month: "2027-04",
                    days: aprilDays
                )
            )
        )

        let viewModel = HostCalendarViewModel(
            listingID: sampleCalendarListingID,
            listingTitle: "Sunny Loft",
            repository: repository,
            initialMonth: "2027-05"
        )

        await viewModel.loadMonth()
        #expect(viewModel.hasLoaded)
        #expect(viewModel.currentMonth == "2027-05")
        #expect(viewModel.monthTitle == "May 2027")
        #expect(viewModel.days.count == 31)

        await viewModel.goToNextMonth()
        #expect(viewModel.currentMonth == "2027-06")
        #expect(viewModel.days.count == 30)

        await viewModel.goToPreviousMonth()
        #expect(viewModel.currentMonth == "2027-05")

        await viewModel.goToPreviousMonth()
        #expect(viewModel.currentMonth == "2027-04")
        #expect(viewModel.days.count == 30)
        #expect(await repository.requestedMonths == ["2027-05", "2027-06", "2027-05", "2027-04"])
    }

    @Test("selects single date, expands inclusive range in either order, and resets anchor")
    func selectsSingleDateAndRanges() {
        let repository = FakeCalendarRepository()
        let viewModel = HostCalendarViewModel(
            listingID: sampleCalendarListingID,
            listingTitle: "Sunny Loft",
            repository: repository,
            initialMonth: "2027-05"
        )

        viewModel.selectDate("2027-05-15")
        #expect(viewModel.selectedStartDate == "2027-05-15")
        #expect(viewModel.selectedEndDate == "2027-05-15")
        #expect(viewModel.selectedDayCount == 1)

        // Second tap earlier than anchor expands [min, max].
        viewModel.selectDate("2027-05-12")
        #expect(viewModel.selectedStartDate == "2027-05-12")
        #expect(viewModel.selectedEndDate == "2027-05-15")
        #expect(viewModel.selectedDayCount == 4)
        #expect(viewModel.isDateSelected("2027-05-13"))
        #expect(!viewModel.isDateSelected("2027-05-16"))

        // Third tap resets anchor to the newly tapped date.
        viewModel.selectDate("2027-05-20")
        #expect(viewModel.selectedStartDate == "2027-05-20")
        #expect(viewModel.selectedEndDate == "2027-05-20")

        viewModel.clearSelection()
        #expect(viewModel.selectedStartDate == nil)
        #expect(viewModel.selectedEndDate == nil)
        #expect(!viewModel.hasSelection)
    }

    @Test("blocks selected dates with reason and unblocks back to available")
    func blocksAndUnblocksSelectedDates() async {
        let repository = FakeCalendarRepository()
        let initialDays = makeMonthDays(month: "2027-05", dayCount: 31)
        let afterBlockDays = makeMonthDays(
            month: "2027-05",
            dayCount: 31,
            blocked: [
                "2027-05-20": "Owner maintenance",
                "2027-05-21": "Owner maintenance",
            ]
        )

        await repository.enqueueFetch(
            .success(
                HostCalendarMonthResponse(
                    listingID: sampleCalendarListingID,
                    month: "2027-05",
                    days: initialDays
                )
            )
        )
        await repository.enqueueBlock(
            .success(
                BlockDatesResponse(
                    listingID: sampleCalendarListingID,
                    blockedDates: [
                        BlockedDateRecord(
                            id: "b1",
                            listingID: sampleCalendarListingID,
                            blockedDate: "2027-05-20",
                            reason: "Owner maintenance",
                            createdAt: "2027-05-01T10:00:00.000Z"
                        ),
                        BlockedDateRecord(
                            id: "b2",
                            listingID: sampleCalendarListingID,
                            blockedDate: "2027-05-21",
                            reason: "Owner maintenance",
                            createdAt: "2027-05-01T10:00:00.000Z"
                        ),
                    ]
                )
            )
        )
        await repository.enqueueFetch(
            .success(
                HostCalendarMonthResponse(
                    listingID: sampleCalendarListingID,
                    month: "2027-05",
                    days: afterBlockDays
                )
            )
        )
        await repository.enqueueUnblock(
            .success(
                UnblockDatesResponse(
                    listingID: sampleCalendarListingID,
                    unblockedDates: ["2027-05-20", "2027-05-21"]
                )
            )
        )
        await repository.enqueueFetch(
            .success(
                HostCalendarMonthResponse(
                    listingID: sampleCalendarListingID,
                    month: "2027-05",
                    days: initialDays
                )
            )
        )

        let viewModel = HostCalendarViewModel(
            listingID: sampleCalendarListingID,
            listingTitle: "Sunny Loft",
            repository: repository,
            initialMonth: "2027-05"
        )
        await viewModel.loadMonth()

        viewModel.selectDate("2027-05-20")
        viewModel.selectDate("2027-05-21")
        viewModel.reasonInput = "  Owner maintenance  "
        await viewModel.blockSelectedDates()

        let blockedCalls = await repository.blockCalls
        #expect(
            blockedCalls == [
                FakeCalendarRepository.BlockCall(
                    listingID: sampleCalendarListingID,
                    startDate: "2027-05-20",
                    endDate: "2027-05-21",
                    reason: "Owner maintenance"
                )
            ]
        )
        #expect(viewModel.days.first { $0.date == "2027-05-20" }?.status == .blocked)
        #expect(viewModel.days.first { $0.date == "2027-05-20" }?.reason == "Owner maintenance")
        #expect(viewModel.days.first { $0.date == "2027-05-21" }?.status == .blocked)
        #expect(viewModel.selectedStartDate == nil)
        #expect(viewModel.reasonInput.isEmpty)
        #expect(viewModel.infoMessage == "Blocked 2 dates.")

        viewModel.selectDate("2027-05-20")
        viewModel.selectDate("2027-05-21")
        await viewModel.unblockSelectedDates()

        let unblockCalls = await repository.unblockCalls
        #expect(
            unblockCalls == [
                FakeCalendarRepository.UnblockCall(
                    listingID: sampleCalendarListingID,
                    startDate: "2027-05-20",
                    endDate: "2027-05-21"
                )
            ]
        )
        #expect(viewModel.days.first { $0.date == "2027-05-20" }?.status == .available)
        #expect(viewModel.days.first { $0.date == "2027-05-21" }?.status == .available)
        #expect(viewModel.infoMessage == "Unblocked 2 dates.")
    }

    @Test("preserves existing days and exposes conflictingDates on 409 CALENDAR_DATE_CONFIRMED")
    func preservesDaysOnConfirmedConflict() async {
        let repository = FakeCalendarRepository()
        let initialDays = makeMonthDays(
            month: "2027-05",
            dayCount: 31,
            blocked: ["2027-05-23": "Prep"],
            confirmed: ["2027-05-24", "2027-05-25"]
        )

        await repository.enqueueFetch(
            .success(
                HostCalendarMonthResponse(
                    listingID: sampleCalendarListingID,
                    month: "2027-05",
                    days: initialDays
                )
            )
        )
        await repository.enqueueBlock(
            .failure(
                CalendarError.serverError(
                    statusCode: 409,
                    code: "CALENDAR_DATE_CONFIRMED",
                    message: "Cannot block dates that already have a confirmed booking.",
                    fieldErrors: [:],
                    conflictingDates: ["2027-05-24", "2027-05-25"]
                )
            )
        )
        await repository.enqueueUnblock(
            .failure(
                CalendarError.serverError(
                    statusCode: 409,
                    code: "CALENDAR_DATE_CONFIRMED",
                    message: "Cannot unblock dates that have a confirmed booking.",
                    fieldErrors: [:],
                    conflictingDates: ["2027-05-24", "2027-05-25"]
                )
            )
        )

        let viewModel = HostCalendarViewModel(
            listingID: sampleCalendarListingID,
            listingTitle: "Sunny Loft",
            repository: repository,
            initialMonth: "2027-05"
        )
        await viewModel.loadMonth()

        viewModel.selectDate("2027-05-23")
        viewModel.selectDate("2027-05-25")
        await viewModel.blockSelectedDates()

        #expect(
            viewModel.bannerError == "Cannot block dates that already have a confirmed booking."
        )
        #expect(viewModel.conflictingDates == ["2027-05-24", "2027-05-25"])
        #expect(!viewModel.isNetworkError)
        #expect(viewModel.days == initialDays)

        await viewModel.unblockSelectedDates()

        #expect(
            viewModel.bannerError == "Cannot unblock dates that have a confirmed booking."
        )
        #expect(viewModel.conflictingDates == ["2027-05-24", "2027-05-25"])
        #expect(!viewModel.isNetworkError)
        #expect(viewModel.days == initialDays)
    }

    @Test("surfaces 403 FORBIDDEN error without retaining retryable action")
    func handlesForbiddenError() async {
        let repository = FakeCalendarRepository()
        await repository.enqueueFetch(
            .failure(
                CalendarError.serverError(
                    statusCode: 403,
                    code: "FORBIDDEN",
                    message: "You do not have permission to manage this listing.",
                    fieldErrors: [:],
                    conflictingDates: []
                )
            )
        )

        let viewModel = HostCalendarViewModel(
            listingID: sampleCalendarListingID,
            listingTitle: "Other Host Loft",
            repository: repository,
            initialMonth: "2027-05"
        )
        await viewModel.loadMonth()

        #expect(viewModel.bannerError == "You do not have permission to manage this listing.")
        #expect(!viewModel.isNetworkError)
        #expect(!viewModel.canRetry)
    }

    @Test("recovers from network error via retryLastAction")
    func recoversFromNetworkErrorOnRetry() async {
        let repository = FakeCalendarRepository()
        let mayDays = makeMonthDays(month: "2027-05", dayCount: 31)

        await repository.enqueueFetch(.failure(CalendarError.networkUnavailable))
        await repository.enqueueFetch(
            .success(
                HostCalendarMonthResponse(
                    listingID: sampleCalendarListingID,
                    month: "2027-05",
                    days: mayDays
                )
            )
        )

        let viewModel = HostCalendarViewModel(
            listingID: sampleCalendarListingID,
            listingTitle: "Sunny Loft",
            repository: repository,
            initialMonth: "2027-05"
        )

        await viewModel.loadMonth()
        #expect(viewModel.isNetworkError)
        #expect(viewModel.bannerError == CalendarError.networkUnavailable.userMessage)
        #expect(viewModel.canRetry)
        #expect(!viewModel.hasLoaded)

        await viewModel.retryLastAction()
        #expect(!viewModel.isNetworkError)
        #expect(viewModel.bannerError == nil)
        #expect(viewModel.hasLoaded)
        #expect(viewModel.days.count == 31)
    }

    @Test("keeps current month in sync when next-month fetch fails and recovers on retry")
    func keepsCurrentMonthAlignedOnFailedMonthSwitch() async {
        let repository = FakeCalendarRepository()
        let mayDays = makeMonthDays(month: "2027-05", dayCount: 31)
        let juneDays = makeMonthDays(month: "2027-06", dayCount: 30)

        await repository.enqueueFetch(
            .success(
                HostCalendarMonthResponse(
                    listingID: sampleCalendarListingID,
                    month: "2027-05",
                    days: mayDays
                )
            )
        )
        await repository.enqueueFetch(.failure(CalendarError.networkUnavailable))
        await repository.enqueueFetch(
            .success(
                HostCalendarMonthResponse(
                    listingID: sampleCalendarListingID,
                    month: "2027-06",
                    days: juneDays
                )
            )
        )

        let viewModel = HostCalendarViewModel(
            listingID: sampleCalendarListingID,
            listingTitle: "Sunny Loft",
            repository: repository,
            initialMonth: "2027-05"
        )
        await viewModel.loadMonth()
        #expect(viewModel.currentMonth == "2027-05")
        #expect(viewModel.gridCells.count == 42)

        await viewModel.goToNextMonth()
        #expect(viewModel.currentMonth == "2027-05")
        #expect(viewModel.days == mayDays)
        #expect(viewModel.gridCells.count == 42)
        #expect(viewModel.isNetworkError)
        #expect(viewModel.canRetry)

        await viewModel.retryLastAction()
        #expect(viewModel.currentMonth == "2027-06")
        #expect(viewModel.days == juneDays)
        #expect(!viewModel.isNetworkError)
        #expect(viewModel.bannerError == nil)
    }
}
