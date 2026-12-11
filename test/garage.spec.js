const assert = require('assert');
const logger = require('../src/logger');
const MQTT = require('../src/mqtt');
const Vehicle = require('../src/vehicle');
const { isActivePlan, withoutAccountAddress, getRecallPayload, logResponseData } = require('../src/garage');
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

    describe('withoutAccountAddress', () => {
        it('drops onstarInfo.address and keeps the other fields', () => {
            const details = vehicleDetailsSample.data.vehicleDetails;
            const result = withoutAccountAddress(details);
            assert.strictEqual('address' in result.onstarInfo, false);
            assert.strictEqual(result.onstarInfo.ownerAccount, details.onstarInfo.ownerAccount);
            assert.strictEqual(result.make, details.make);
        });

        it('does not mutate the input', () => {
            const details = structuredClone(vehicleDetailsSample.data.vehicleDetails);
            withoutAccountAddress(details);
            assert.ok(details.onstarInfo.address);
        });

        it('returns data without onstarInfo unchanged', () => {
            const data = { warrantyInfo: [] };
            assert.strictEqual(withoutAccountAddress(data), data);
        });
    });

    describe('logResponseData', () => {
        let messages;
        let originalInfo;
        let originalDebug;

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
        });

        const assertNoAddress = () => {
            const address = vehicleDetailsSample.data.vehicleDetails.onstarInfo.address;
            const joined = messages.join('\n');
            assert.ok(!joined.includes('"address"'), 'address key was logged');
            [address.line1, address.line2, address.city].forEach(value =>
                assert.ok(!joined.includes(value), `address value was logged: ${value}`));
        };

        it('does not log the account address from vehicle details (info or debug)', () => {
            logResponseData('VEHICLE DETAILS', vehicleDetailsSample.data.vehicleDetails);
            assert.ok(messages.some(m => m.startsWith('onstarInfo:')));
            assertNoAddress();
        });

        it('does not log the account address from the OnStar plan', () => {
            logResponseData('ONSTAR PLAN', onstarPlanSample.data.vehicleDetails, { arrayKey: 'planInfo', itemLabel: 'Plan' });
            assert.ok(messages.some(m => m.startsWith('onstarInfo:')));
            assert.ok(messages.some(m => m.startsWith('  Plan 1:')));
            assertNoAddress();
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
