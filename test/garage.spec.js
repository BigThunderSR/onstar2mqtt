const assert = require('assert');
const logger = require('../src/logger');
const MQTT = require('../src/mqtt');
const Vehicle = require('../src/vehicle');
const { isActivePlan, getRecallPayload, logResponseData } = require('../src/garage');
const vehicleDetailsSample = require('./command-sample-getVehicleDetails.json');
const onstarPlanSample = require('./command-sample-getOnstarPlan.json');
const recallSample = require('./command-sample-getVehicleRecallInfo.json');

describe('Garage API helpers', () => {
    describe('isActivePlan', () => {
        it('matches "active" case-insensitively', () => {
            ['Active', 'ACTIVE', 'active'].forEach(status => assert.strictEqual(isActivePlan({ status }), true, status));
        });

        it('does not count NotActive or other statuses', () => {
            ['NotActive', 'INACTIVE', 'Expired', '', undefined, null].forEach(status =>
                assert.strictEqual(isActivePlan({ status }), false, String(status)));
            assert.strictEqual(isActivePlan(undefined), false);
        });

        it('counts Active and ACTIVE but not NotActive in the sample plan', () => {
            const planInfo = onstarPlanSample.data.vehicleDetails.planInfo;
            assert.deepStrictEqual(planInfo.map(p => p.status), ['Active', 'ACTIVE', 'NotActive']);
            assert.strictEqual(planInfo.filter(isActivePlan).length, 2);
        });
    });

    describe('logResponseData', () => {
        let messages;
        let originalInfo;
        let originalDebug;
        const onstarInfo = vehicleDetailsSample.data.vehicleDetails.onstarInfo;
        const addressValues = [onstarInfo.address.line1, onstarInfo.address.line2, onstarInfo.address.city];

        beforeEach(() => {
            messages = [];
            originalInfo = logger.info;
            originalDebug = logger.debug;
            logger.info = msg => { messages.push(String(msg)); };
            logger.debug = msg => { messages.push(String(msg)); };
        });

        afterEach(() => {
            logger.info = originalInfo;
            logger.debug = originalDebug;
            delete process.env.LOG_REDACT;
        });

        const assertAccountMasked = () => {
            const joined = messages.join('\n');
            assert.ok(joined.includes('"address":"<REDACTED>"'), 'address was not masked');
            assert.ok(joined.includes('"ownerAccount":"<REDACTED>"'), 'ownerAccount was not masked');
            addressValues.forEach(value => assert.ok(!joined.includes(value), `address value was logged: ${value}`));
            assert.ok(!joined.includes(`"ownerAccount":"${onstarInfo.ownerAccount}"`));
        };

        it('logs the account address and owner account when LOG_REDACT is off', () => {
            logResponseData('VEHICLE DETAILS', vehicleDetailsSample.data.vehicleDetails);
            const joined = messages.join('\n');
            addressValues.forEach(value => assert.ok(joined.includes(value), `missing ${value}`));
            assert.ok(joined.includes(`"ownerAccount":"${onstarInfo.ownerAccount}"`));
        });

        it('masks the address and owner account in vehicle details when LOG_REDACT=true (info and debug)', () => {
            process.env.LOG_REDACT = 'true';
            logResponseData('VEHICLE DETAILS', vehicleDetailsSample.data.vehicleDetails);
            assert.ok(messages.some(m => m.startsWith('onstarInfo:')));
            assertAccountMasked();
        });

        it('masks the address and owner account in the OnStar plan when LOG_REDACT=true', () => {
            process.env.LOG_REDACT = 'true';
            logResponseData('ONSTAR PLAN', onstarPlanSample.data.vehicleDetails, { arrayKey: 'planInfo', itemLabel: 'Plan' });
            assert.ok(messages.some(m => m.startsWith('  Plan 1:')));
            assertAccountMasked();
        });

        it('does not mutate the input when redacting', () => {
            process.env.LOG_REDACT = 'true';
            const details = structuredClone(vehicleDetailsSample.data.vehicleDetails);
            logResponseData('VEHICLE DETAILS', details);
            assert.deepStrictEqual(details, vehicleDetailsSample.data.vehicleDetails);
        });
    });

    describe('getRecallPayload', () => {
        const mqttHA = new MQTT(new Vehicle({ vin: '1G1FW6S07N4123456', make: 'Chevrolet', model: 'Blazer EV', year: 2024 }));

        it('accepts the onstarjs2 result without a response wrapper', () => {
            const payload = getRecallPayload(recallSample);
            assert.strictEqual(payload, recallSample);
            assert.strictEqual(mqttHA.getVehicleRecallStatePayload(payload).recall_count, 1);
        });

        it('accepts a response-wrapped result', () => {
            assert.strictEqual(getRecallPayload({ response: recallSample }), recallSample);
        });

        it('accepts an empty recall list (HTTP 204 from GM)', () => {
            const res = { data: { vehicleDetails: { recallInfo: [] } } };
            assert.strictEqual(getRecallPayload(res), res);
            assert.strictEqual(mqttHA.getVehicleRecallStatePayload(res).recall_count, 0);
        });

        it('returns null when recallInfo is missing', () => {
            assert.strictEqual(getRecallPayload(undefined), null);
            assert.strictEqual(getRecallPayload({ data: { vehicleDetails: {} } }), null);
            assert.strictEqual(getRecallPayload({ response: {} }), null);
        });
    });
});
