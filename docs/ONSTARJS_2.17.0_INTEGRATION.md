# onstarjs2 2.17.0 Integration Summary (Garage API Migration)

## Overview

GM retired the GraphQL garage endpoint `POST /mbff/garage/v1`, which broke the vehicle list, vehicle details, OnStar plan, recall and warranty requests (#1108). onstarjs2 2.17.0 (BigThunderSR/OnStarJS PR #936) moves these methods to new GET endpoints:

| Method                 | New endpoint                                        |
| ---------------------- | --------------------------------------------------- |
| `getAccountVehicles`   | `/API-10278/mbff/garage-assets/v1/assets`           |
| `getVehicleDetails`    | `/API-10276/mbff/vehicle-details/v1/{VIN}/details`  |
| `getOnstarPlan`        | `/API-10276/mbff/vehicle-details/v1/{VIN}/plans`    |
| `getVehicleRecallInfo` | `/API-10276/mbff/vehicle-details/v1/{VIN}/recalls`  |
| `getWarrantyInfo`      | `/API-10276/mbff/vehicle-details/v1/{VIN}/warranty` |

The library keeps the `data.vehicles` and `data.vehicleDetails` wrappers, but the GraphQL transport fields (`errors`, `extensions`, `dataPresent`) are gone and some data fields changed. See the upstream [GARAGE_API_MIGRATION.md](https://github.com/BigThunderSR/OnStarJS/blob/master/docs/GARAGE_API_MIGRATION.md) for the full field comparison.

## Result Shape Changes That Affect OnStar2MQTT

- **No `.response` wrapper**: all garage methods resolve to `{ data: { ... } }`.
- **`year`**: a string in `getAccountVehicles`, a number in `getVehicleDetails` / `getOnstarPlan`.
- **Plans**: only `planInfo[]` is returned. `planExpiryInfo`, `offers`, `activePlans` and `orders` are gone. New `planInfo[]` fields: `offeringId`, `planName`, `type` (e.g. `ONSTAR`, `DATA`, `SXM`), `planType`, `isExpiring`. Plan `status` values include `Active`, `ACTIVE` and `NotActive`.
- **`onstarInfo`**: now includes `accountType` and the account holder's `address` (`line1`, `line2`, `city`, `stateOrProvince`, `country`, `postalCode`) in both `getVehicleDetails` and `getOnstarPlan`.
- **Recalls**: GM answers some vehicles with HTTP 204; the library maps that to `recallInfo: []`.
- **SiriusXM**: `getSxmSubscriptionInfo` is deprecated. It makes no request and resolves to `{ deprecated: true, deprecationWarning, data: { vehicleDetails: { sxmSubscriptionInfo: null } } }`.

## Changes Made

### OnStar Plan sensor (`src/index.js`)

- Active plans are counted with an exact, case-insensitive match on `active`, so `Active` and `ACTIVE` count and `NotActive` does not. Previously only `Active` was counted.
- The `plan_expiry_info` attribute was removed (it was always `[]`). The new plan fields are already published inside `plan_info`.

### Account address and owner account follow `LOG_REDACT` (`src/garage.js`, `src/redact.js`)

`logResponseData()` (moved from `src/index.js`) logs every key of the Get Vehicle Details and Get OnStar Plan results, with nested objects in full at info level (≤200 characters) or debug level. It builds plain strings, so `LOG_REDACT`'s key-based masking never ran on them, and `address` and `ownerAccount` were not masked keys. With `LOG_REDACT=true` the address and the owner account number were therefore logged anyway.

- `address` and `ownerAccount` were added to the masked keys in `src/redact.js`, along with `acctNum` (`permissions.accountPermissions[].acctNum`, an account number defined by GM's schema but empty in every capture so far).
- `logResponseData()` now applies `redactIfEnabled()` before formatting, so all masked keys (and VIN/email patterns) are scrubbed there when `LOG_REDACT=true`. With `LOG_REDACT` off, the output is unchanged.

The address was never part of the published MQTT sensor states.

### SiriusXM (`src/index.js`, `src/mqtt.js`)

- When the result has `deprecated: true`, the SXM sensor state is `Unavailable` with `deprecated: true` and a `message` attribute, instead of `None` (which suggested no subscription).
- The Get SXM Subscription Info button was removed from auto-discovery. The command remains available on the command topic. The old retained button config is not cleared automatically; see HA-MQTT.md for the manual cleanup.
- `planInfo` can contain a `type: "SXM"` entry. On the tested account it appeared only for the vehicle with a SiriusXM subscription (status `ACTIVE`, `isExpiring: true`, `additionalInfo.radioId`), but it had no plan name, product code or dates, so it cannot replace the old SXM data (package, expiry, subscription list). It is not mapped to the SXM sensor. It remains in the OnStar Plan sensor's `plan_info` and is counted in `active_plans`.

### Recall paths (`src/index.js`)

`getVehicleRecallInfo` has returned the payload without a `.response` wrapper since it was added (onstarjs2 2.12.0), with GraphQL and with the new endpoint. Two paths only looked at `.response`:

- **`checkRecalls`** (startup and `ONSTAR_RECALL_REFRESH`, default 7 days) always logged `No recall data received from getVehicleRecallInfo` and never published.
- **Get Vehicle Recall Info button / command** never published the recall sensor (`data.response.data` was undefined, so the recall block was skipped).

The sensor stayed current because `publishVehicleRecalls()` runs on every poll and already handled both shapes. Both paths now use the shared `getRecallPayload()` helper. `publishVehicleRecalls()` was not changed.

### Vehicle info fallback (`src/vehicle-info.js`)

`fetchVehicleDetailsInfo()` passes the numeric `year` through unchanged. `Vehicle.toString()`, the device*tracker `unique_id` round-trip (`parseTrackerConfig`), the sensor device `model` and the `.vehicle_info*<VIN>.json`cache produce the same values for`2024`and`"2024"`(covered by tests). The comment was corrected: details come from a separate endpoint, not a different query on the garage endpoint. Any error from`getVehicleDetails`(for example on vehicles without a subscription) is caught and the fallback returns`null`, as before.

### `src/deps/index.cjs`

Not used at runtime (`src/index.js` requires `onstarjs2` directly; nothing requires `src/deps`). Left unchanged.

## Tests

- New `test/garage.spec.js`: active-plan counting (`Active`/`ACTIVE`/`NotActive`), `logResponseData()` output with `LOG_REDACT` off (address and owner account logged) and on (masked at info and debug level), and recall payload extraction (bare, wrapped, empty 204 list, missing).
- `test/redact.spec.js`: `address`, `ownerAccount` and `acctNum` are masked by key.
- `test/vehicle-info.spec.js`: numeric `year` from vehicle details.
- `test/command-sample-*.json` (garage methods): replaced with synthetic fixtures generated by running synthetic GET payloads through the onstarjs2 2.17.0 methods. `test/commands-new.spec.js` and `test/recall-sensor.spec.js` were updated to match.

## Live Check

A read-only run against one vehicle (isolated test broker, `LOG_REDACT=true`, `LOG_LEVEL=debug`), comparing `main` with this change:

| Check                                             | `main`                         | This change       |
| ------------------------------------------------- | ------------------------------ | ----------------- |
| Account address in logs (`LOG_REDACT=true`)       | Yes (keys and values)          | No (`<REDACTED>`) |
| Owner account number in logs (`LOG_REDACT=true`)  | Not checked                    | No                |
| Account address in MQTT                           | No                             | No                |
| Recall sensor published by startup `checkRecalls` | No ("No recall data received") | Yes               |
| Recall sensor published by the recall command     | No                             | Yes               |
| OnStar Plan `plan_expiry_info`                    | Present (`[]`)                 | Removed           |
| SXM sensor state                                  | `None`                         | `Unavailable`     |
| SXM button config published                       | Yes                            | No                |

That vehicle returned `year` as a string from `getAccountVehicles` and as a number (same value) from `getVehicleDetails`, plan statuses `Active` and `NotActive`, and plan types `ONSTAR` and `DATA`. Its `planInfo` entries also included `expiryDate` and `cancelDate`.

A second vehicle on the same login (also a shared/`DRIVER` vehicle) was run with this change only. All rows above matched the "This change" column. In addition:

- Plan statuses were `Active`, `ACTIVE` and `NotActive`: the sensor reported 3 active plans, where the old exact `'Active'` match would have reported 2. The `ACTIVE` entry was the `SXM` one.
- Plan types included `SXM`. That entry carried an extra `additionalInfo.radioId` field; `plan_info` (published to MQTT) includes it, as did the full `planInfo` on `main`. This vehicle has a SiriusXM subscription; the first vehicle has none and had no SXM entry. The SXM entry had no plan name, product code or dates.
- `getVehicleRecallInfo` returned no recalls and the recall sensor was published with `0`.
- `proactiveAlert` and `setHotspotInfo` were ineligible, and `onstarInfo` had no `associatedDate` or `accountType`.

An owner (primary) account was then run with this change (`LOG_REDACT=true`, `LOG_LEVEL=debug`). Its `onstarInfo` had `isShared: false` plus `associatedDate` and `accountType`, and `permissions.accountPermissions` was empty (so `acctNum` could not be checked). Every identifying value GM returned (address fields, `ownerAccount`, `onstarAccountNumber`, `vehicleId`, VIN, radio ID) was searched for in the logs: none appeared. In MQTT, only the VIN (topics and device identifiers, by design) and the SXM entry's `additionalInfo.radioId` inside `plan_info` appeared; the latter is unchanged from `main`, which also published the full `planInfo`.

## Shared (Driver) Accounts

The previous docs said shared accounts receive partial plan data. In the onstarjs2 2.17.0 testing (owner and shared account compared on the same vehicles), `planInfo` was identical. Differences on the shared account: `onstarInfo.isShared` is `true`, `associatedDate` and `accountType` are absent, there are fewer `permissions`, and `proactiveAlert` and `setHotspotInfo` are ineligible.

## Compatibility

- **onstarjs2:** 2.17.0+
- All test data is synthetic.
