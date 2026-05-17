# Security Specification for Zoya AI Assistant

## Data Invariants
1. A user profile MUST belong to the authenticated user (`request.auth.uid == userId`).
2. The `email` field is immutable after creation and must match the authenticated user's email.
3. The `updatedAt` field must always be the server time.
4. `memories` is an array of strings, strictly limited to 50 items to prevent resource exhaustion.
5. `preferences` must be a map with specific structure.

## The Dirty Dozen Payloads
1. **Identity Spoofing**: Try to create a profile for another user (`userId != auth.uid`).
2. **Email Hijacking**: Try to set an email that doesn't match the auth token.
3. **Malicious ID**: Attempt to use a 1MB string or junk characters as a `userId`.
4. **Shadow Field Injection**: Add a `role: 'admin'` field to the user document.
5. **Memory Bloat**: Try to save a memory list with 10,000 items.
6. **Time Travel**: Try to set `updatedAt` to a past or future date instead of `request.time`.
7. **Immutable Breach**: Attempt to change `uid` during an update.
8. **Email Mutation**: Attempt to change `email` during an update.
9. **PII Leak**: Try to read another user's profile without being authenticated as them.
10. **Type Poisoning**: Send a string for the `preferences` field which expects a map.
11. **State Shortcut**: (N/A for this app, but if we had status, we'd try to skip steps).
12. **Ghost Update**: Try to update `displayName` while also sneaking in a `memories` change in a branch that only allows `preferences`.
