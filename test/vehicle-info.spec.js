const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const Vehicle = require('../src/vehicle');
const MQTT = require('../src/mqtt');
const {
    getVehicleInfoCacheFile,
    getConfiguredVehicleInfo,
    saveVehicleInfo,
    loadVehicleInfo,
    isVehicleListUnavailable,
    fetchVehicleDetailsInfo,
    parseTrackerConfig,
    parseSensorDeviceConfig,
    readRetainedVehicleInfo,
} = require('../src/vehicle-info');

const VIN = 'TEST1234567890123';
const vehicleData = { vin: VIN, make: 'Chevrolet', model: 'Bolt EUV', year: 2023 };

class FakeClient extends EventEmitter {
    constructor(retained = {}) {
        super();
        this.retained = retained;
        this.unsubscribed = [];
    }
    subscribe(topics, cb) {
        cb(null);
        setImmediate(() => topics.forEach(t => {
            if (this.retained[t] !== undefined) this.emit('message', t, Buffer.from(this.retained[t]));
        }));
    }
    unsubscribe(topics) {
        this.unsubscribed.push(...topics);
    }
}

describe('Vehicle info fallback', () => {
    describe('getConfiguredVehicleInfo', () => {
        it('returns trimmed values for set variables', () => {
            const env = { ONSTAR_VEHICLE_MAKE: ' Chevrolet ', ONSTAR_VEHICLE_MODEL: 'Bolt EUV', ONSTAR_VEHICLE_YEAR: '2023' };
            assert.deepStrictEqual(getConfiguredVehicleInfo(env), { make: 'Chevrolet', model: 'Bolt EUV', year: '2023' });
        });

        it('omits unset or blank variables', () => {
            assert.deepStrictEqual(getConfiguredVehicleInfo({ ONSTAR_VEHICLE_MODEL: 'Bolt EUV', ONSTAR_VEHICLE_YEAR: '  ' }), { model: 'Bolt EUV' });
            assert.deepStrictEqual(getConfiguredVehicleInfo({}), {});
        });
    });

    describe('cache file', () => {
        let dir;
        beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vehinfo-')); });
        afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

        it('round-trips make/model/year', () => {
            saveVehicleInfo(new Vehicle(vehicleData), dir);
            assert.deepStrictEqual(loadVehicleInfo(VIN, dir), { make: 'Chevrolet', model: 'Bolt EUV', year: 2023 });
        });

        it('returns null when no cache exists', () => {
            assert.strictEqual(loadVehicleInfo(VIN, dir), null);
        });

        it('ignores a cache for a different VIN', () => {
            fs.writeFileSync(getVehicleInfoCacheFile(VIN, dir), JSON.stringify({ ...vehicleData, vin: 'OTHER000000000000' }));
            assert.strictEqual(loadVehicleInfo(VIN, dir), null);
        });

        it('returns null for a corrupt cache file', () => {
            fs.writeFileSync(getVehicleInfoCacheFile(VIN, dir), '{not json');
            assert.strictEqual(loadVehicleInfo(VIN, dir), null);
        });
    });

    describe('isVehicleListUnavailable', () => {
        const httpError = status => Object.assign(new Error(`Request Failed with status ${status}`), { response: { status } });

        it('falls back on 404 and 5xx from GM', () => {
            [404, 500, 502, 503, 504].forEach(status => assert.strictEqual(isVehicleListUnavailable(httpError(status)), true, String(status)));
        });

        it('stays fatal on auth and other client errors', () => {
            [400, 401, 403, 429].forEach(status => assert.strictEqual(isVehicleListUnavailable(httpError(status)), false, String(status)));
        });

        it('stays fatal on errors without an HTTP response', () => {
            assert.strictEqual(isVehicleListUnavailable(new Error('Provided VIN does not appear to be an authorized VIN for this OnStar account.')), false);
            assert.strictEqual(isVehicleListUnavailable(new Error('No response')), false);
            assert.strictEqual(isVehicleListUnavailable(undefined), false);
        });
    });

    describe('fetchVehicleDetailsInfo', () => {
        const details = { vin: VIN, make: 'Chevrolet', model: 'Bolt EUV', year: '2023' };
        const commandsReturning = res => ({ getVehicleDetails: async () => res });

        it('returns make/model/year from the vehicleDetails response', async () => {
            const info = await fetchVehicleDetailsInfo(commandsReturning({ errors: [], data: { vehicleDetails: details } }), VIN);
            assert.deepStrictEqual(info, { make: 'Chevrolet', model: 'Bolt EUV', year: '2023' });
        });

        it('accepts the response-wrapped shape', async () => {
            const info = await fetchVehicleDetailsInfo(commandsReturning({ response: { data: { vehicleDetails: details } } }), VIN);
            assert.deepStrictEqual(info, { make: 'Chevrolet', model: 'Bolt EUV', year: '2023' });
        });

        it('returns null when a field is missing', async () => {
            const info = await fetchVehicleDetailsInfo(commandsReturning({ data: { vehicleDetails: { ...details, year: null } } }), VIN);
            assert.strictEqual(info, null);
        });

        it('returns null for a different VIN', async () => {
            const info = await fetchVehicleDetailsInfo(commandsReturning({ data: { vehicleDetails: { ...details, vin: 'OTHER000000000000' } } }), VIN);
            assert.strictEqual(info, null);
        });

        it('returns null when the request fails', async () => {
            const commands = { getVehicleDetails: async () => { throw new Error('Request Failed with status 404 - Not Found'); } };
            assert.strictEqual(await fetchVehicleDetailsInfo(commands, VIN), null);
        });

        it('passes a numeric year through unchanged', async () => {
            const info = await fetchVehicleDetailsInfo(commandsReturning({ data: { vehicleDetails: { ...details, year: 2023 } } }), VIN);
            assert.deepStrictEqual(info, { make: 'Chevrolet', model: 'Bolt EUV', year: 2023 });
        });

        it('numeric year from details gives the same name, tracker unique_id, device model and cache as the string year from the vehicle list', async () => {
            const fromList = new Vehicle({ ...details, year: '2023' });
            const fromDetails = new Vehicle({ vin: VIN, ...await fetchVehicleDetailsInfo(commandsReturning({ data: { vehicleDetails: { ...details, year: 2023 } } }), VIN) });
            assert.strictEqual(fromDetails.toString(), fromList.toString());

            const name = fromDetails.toString();
            const payload = { name, unique_id: MQTT.convertName(name) + '_device_tracker_' + VIN };
            assert.strictEqual(new Vehicle({ vin: VIN, ...parseTrackerConfig(payload, VIN) }).toString(), name);
            assert.deepStrictEqual(new MQTT(fromDetails).getDevicePayload(), new MQTT(fromList).getDevicePayload());

            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vehinfo-'));
            try {
                saveVehicleInfo(fromDetails, dir);
                assert.strictEqual(new Vehicle({ vin: VIN, ...loadVehicleInfo(VIN, dir) }).toString(), name);
            } finally {
                fs.rmSync(dir, { recursive: true, force: true });
            }
        });
    });

    describe('parseTrackerConfig', () => {
        it('reproduces the original Vehicle.toString() exactly', () => {
            const original = new Vehicle(vehicleData);
            const name = original.toString();
            const payload = { name, unique_id: MQTT.convertName(name) + '_device_tracker_' + VIN };
            const restored = new Vehicle({ vin: VIN, ...parseTrackerConfig(payload, VIN) });
            assert.strictEqual(restored.toString(), name);
        });

        it('rejects a tracker config for another VIN', () => {
            const payload = { name: '2023 Chevrolet Bolt EUV', unique_id: '2023_chevrolet_bolt_euv_device_tracker_OTHER000000000000' };
            assert.strictEqual(parseTrackerConfig(payload, VIN), null);
        });

        it('rejects names with fewer than three parts', () => {
            const payload = { name: '2023 Chevrolet', unique_id: `x_device_tracker_${VIN}` };
            assert.strictEqual(parseTrackerConfig(payload, VIN), null);
        });
    });

    describe('parseSensorDeviceConfig', () => {
        it('reproduces the original Vehicle.toString()', () => {
            const original = new Vehicle(vehicleData);
            const mqttHA = new MQTT(original);
            const { payload } = mqttHA.createPollingStatusMessageSensorConfigPayload('t', true);
            const restored = new Vehicle({ vin: VIN, ...parseSensorDeviceConfig(payload) });
            assert.strictEqual(restored.toString(), original.toString());
        });

        it('returns null when device info is missing', () => {
            assert.strictEqual(parseSensorDeviceConfig({}), null);
        });
    });

    describe('readRetainedVehicleInfo', () => {
        const trackerTopic = `homeassistant/device_tracker/${VIN}/config`;
        const sensorTopic = `homeassistant/sensor/${VIN}/polling_status_message/config`;
        const name = '2023 Chevrolet Bolt EUV';
        const tracker = JSON.stringify({ name, unique_id: MQTT.convertName(name) + '_device_tracker_' + VIN });
        const sensor = JSON.stringify({ device: { manufacturer: 'Chevrolet', model: '2023 Bolt EUV' } });

        it('prefers the device_tracker config', async () => {
            const client = new FakeClient({ [trackerTopic]: tracker, [sensorTopic]: sensor });
            const info = await readRetainedVehicleInfo(client, 'homeassistant', VIN, 200);
            assert.deepStrictEqual(info, { year: '2023', make: 'Chevrolet', model: 'Bolt EUV' });
            assert.deepStrictEqual(client.unsubscribed, [trackerTopic, sensorTopic]);
            assert.strictEqual(client.listenerCount('message'), 0);
        });

        it('falls back to the sensor device config', async () => {
            const client = new FakeClient({ [sensorTopic]: sensor });
            const info = await readRetainedVehicleInfo(client, 'homeassistant', VIN, 50);
            assert.deepStrictEqual(info, { year: '2023', make: 'Chevrolet', model: 'Bolt EUV' });
        });

        it('returns null when nothing is retained', async () => {
            const client = new FakeClient();
            assert.strictEqual(await readRetainedVehicleInfo(client, 'homeassistant', VIN, 50), null);
            assert.strictEqual(client.listenerCount('message'), 0);
        });

        it('ignores empty or invalid payloads', async () => {
            const client = new FakeClient({ [trackerTopic]: '', [sensorTopic]: 'nope' });
            assert.strictEqual(await readRetainedVehicleInfo(client, 'homeassistant', VIN, 50), null);
        });
    });
});
