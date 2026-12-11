# onstarjs2 2.17.0 Integration Summary (Garage API Migration)

## Overview

GM retired the GraphQL garage endpoint `POST /mbff/garage/v1`, which broke the vehicle list, vehicle details, OnStar plan, recall and warranty requests (#1108). onstarjs2 2.17.0 (BigThunderSR/OnStarJS PR #936) moves these methods to new GET endpoints:

| Method                 | New endpoint                                                  |
| ---------------------- | ------------------------------------------------------------- |
| `getAccountVehicles`   | `/API-10278/mbff/garage-assets/v1/assets`                     |
| `getVehicleDetails`    | `/API-10276/mbff/vehicle-details/v1/{VIN}/details`            |
| `getOnstarPlan`        | `/API-10276/mbff/vehicle-details/v1/{VIN}/plans`              |
| `getVehicleRecallInfo` | `/API-10276/mbff/vehicle-details/v1/{VIN}/recalls`            |
| `getWarrantyInfo`      | `/API-10276/mbff/vehicle-details/v1/{VIN}/warranty`           |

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

### Account address kept out of logs (`src/garage.js`)

`logResponseData()` (moved from `src/index.js`) logs every key of the Get Vehicle Details and Get OnStar Plan results, with nested objects in full at info level (≤200 characters) or debug level. That would have logged `onstarInfo.address`, and `LOG_REDACT` does not cover it because the output is pre-formatted strings and `address` is not a sensitive key. `logResponseData()` now drops `onstarInfo.address` before logging. The address was never part of the published MQTT sensor states.

### SiriusXM (`src/index.js`, `src/mqtt.js`)

- When the result has `deprecated: true`, the SXM sensor state is `Unavailable` with `deprecated: true` and a `message` attribute, instead of `None` (which suggested no subscription).
- The Get SXM Subscription Info button was removed from auto-discovery. The command remains available on the command topic. The old retained button config is not cleared automatically; see HA-MQTT.md for the manual cleanup.
- Whether `planInfo` entries with `type: "SXM"` can replace the old SXM data has not been verified, so they are not mapped to the SXM sensor.

### Recall paths (`src/index.js`)

`getVehicleRecallInfo` has returned the payload without a `.response` wrapper since it was added (onstarjs2 2.12.0), with GraphQL and with the new endpoint. Two paths only looked at `.response`:

- **`checkRecalls`** (startup and `ONSTAR_RECALL_REFRESH`, default 7 days) always logged `No recall data received from getVehicleRecallInfo` and never published.
- **Get Vehicle Recall Info button / command** never published the recall sensor (`data.response.data` was undefined, so the recall block was skipped).

The sensor stayed current because `publishVehicleRecalls()` runs on every poll and already handled both shapes. Both paths now use the shared `getRecallPayload()` helper. `publishVehicleRecalls()` was not changed.

### Vehicle info fallback (`src/vehicle-info.js`)

`fetchVehicleDetailsInfo()` passes the numeric `year` through unchanged. `Vehicle.toString()`, the device_tracker `unique_id` round-trip (`parseTrackerConfig`), the sensor device `model` and the `.vehicle_info_<VIN>.json` cache produce the same values for `2024` and `"2024"` (covered by tests). The comment was corrected: details come from a separate endpoint, not a different query on the garage endpoint. Any error from `getVehicleDetails` (for example on vehicles without a subscription) is caught and the fallback returns `null`, as before.

### `src/deps/index.cjs`

Not used at runtime (`src/index.js` requires `onstarjs2` directly; nothing requires `src/deps`). Left unchanged.

## Tests

- New `test/garage.spec.js`: active-plan counting (`Active`/`ACTIVE`/`NotActive`), address exclusion from `logResponseData()` output at info and debug level, and recall payload extraction (bare, wrapped, empty 204 list, missing).
- `test/vehicle-info.spec.js`: numeric `year` from vehicle details.
- `test/command-sample-*.json` (garage methods): replaced with synthetic fixtures generated by running synthetic GET payloads through the onstarjs2 2.17.0 methods. `test/commands-new.spec.js` and `test/recall-sensor.spec.js` were updated to match.

## Live Check

A read-only run against one vehicle (isolated test broker, `LOG_REDACT=true`, `LOG_LEVEL=debug`), comparing `main` with this change:

| Check                                             | `main`                          | This change              |
| ------------------------------------------------- | ------------------------------- | ------------------------ |
| Account address in logs                           | Yes (keys and values)           | No                       |
| Account address in MQTT                           | No                              | No                       |
| Recall sensor published by startup `checkRecalls` | No ("No recall data received")  | Yes                      |
| Recall sensor published by the recall command     | No                              | Yes                      |
| OnStar Plan `plan_expiry_info`                    | Present (`[]`)                  | Removed                  |
| SXM sensor state                                  | `None`                          | `Unavailable`            |
| SXM button config published                       | Yes                             | No                       |

That vehicle returned `year` as a string from `getAccountVehicles` and as a number (same value) from `getVehicleDetails`, plan statuses `Active` and `NotActive`, and plan types `ONSTAR` and `DATA`. Its `planInfo` entries also included `expiryDate` and `cancelDate`.

## Shared (Driver) Accounts

The previous docs said shared accounts receive partial plan data. In the onstarjs2 2.17.0 testing (owner and shared account compared on the same vehicles), `planInfo` was identical. Differences on the shared account: `onstarInfo.isShared` is `true`, `associatedDate` and `accountType` are absent, there are fewer `permissions`, and `proactiveAlert` and `setHotspotInfo` are ineligible.

## Compatibility

- **onstarjs2:** 2.17.0+
- All test data is synthetic.
