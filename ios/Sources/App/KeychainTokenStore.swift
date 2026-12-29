import Foundation
import MiniAirbnbCore
import Security

nonisolated enum KeychainTokenStoreError: Error, Equatable, Sendable {
    case encodingFailed
    case unexpectedStatus(OSStatus)
}

// Explicitly nonisolated because the app target defaults to MainActor isolation while TokenStore is Sendable.
nonisolated final class KeychainTokenStore: TokenStore {
    private let service: String
    private let account: String

    init(
        service: String = "com.miniairbnb.app.auth",
        account: String = "session_token"
    ) {
        self.service = service
        self.account = account
    }

    func readToken() -> String? {
        var query = baseQuery()
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne

        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else {
            return nil
        }

        guard let token = String(data: data, encoding: .utf8), !token.isEmpty else {
            return nil
        }
        return token
    }

    func writeToken(_ token: String) throws {
        guard let encoded = token.data(using: .utf8) else {
            throw KeychainTokenStoreError.encodingFailed
        }

        let query = baseQuery()
        let attributesToUpdate: [String: Any] = [
            kSecValueData as String: encoded,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]

        let updateStatus = SecItemUpdate(query as CFDictionary, attributesToUpdate as CFDictionary)
        if updateStatus == errSecSuccess {
            return
        }

        if updateStatus == errSecItemNotFound {
            var addQuery = query
            addQuery[kSecValueData as String] = encoded
            addQuery[kSecAttrAccessible as String] =
                kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            let addStatus = SecItemAdd(addQuery as CFDictionary, nil)
            if addStatus == errSecSuccess {
                return
            }
            // Retry update if another call inserted the same keychain item concurrently.
            if addStatus == errSecDuplicateItem {
                let retryStatus = SecItemUpdate(
                    query as CFDictionary,
                    attributesToUpdate as CFDictionary
                )
                if retryStatus == errSecSuccess {
                    return
                }
                throw KeychainTokenStoreError.unexpectedStatus(retryStatus)
            }
            throw KeychainTokenStoreError.unexpectedStatus(addStatus)
        }

        throw KeychainTokenStoreError.unexpectedStatus(updateStatus)
    }

    func clearToken() throws {
        let status = SecItemDelete(baseQuery() as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw KeychainTokenStoreError.unexpectedStatus(status)
        }
    }

    private func baseQuery() -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }
}
