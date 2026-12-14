const assert = require('assert');
const Commands = require('../src/commands');

const refreshEVChargingMetricsSampleData = require('./command-sample-refreshEVChargingMetrics.json');

describe('Commands', () => {
    let commands;

    beforeEach(() => {
        // Create a mock onstar object
        const onstarMock = {
            getAccountVehicles: () => Promise.resolve(),
            start: () => Promise.resolve(),
            cancelStart: () => Promise.resolve(),
            alert: () => Promise.resolve(),
            cancelAlert: () => Promise.resolve(),
            flashLights: () => Promise.resolve(),
            stopLights: () => Promise.resolve(),
            lockDoor: () => Promise.resolve(),
            unlockDoor: () => Promise.resolve(),
            lockTrunk: () => Promise.resolve(),
            unlockTrunk: () => Promise.resolve(),
            setChargeLevelTarget: () => Promise.resolve(),
            stopCharging: () => Promise.resolve(),
            chargeOverride: () => Promise.resolve(),
            cancelChargeOverride: () => Promise.resolve(),
            getChargingProfile: () => Promise.resolve(),
            setChargingProfile: () => Promise.resolve(),
            location: () => Promise.resolve(),
            diagnostics: () => Promise.resolve(),
            enginerpm: () => Promise.resolve(),
            getVehicleDetails: () => Promise.resolve(),
            getOnstarPlan: () => Promise.resolve(),
            getEVChargingMetrics: () => Promise.resolve(),
            refreshEVChargingMetrics: () => Promise.resolve(refreshEVChargingMetricsSampleData),
            getVehicleRecallInfo: () => Promise.resolve(),
            getWarrantyInfo: () => Promise.resolve(),
            getSxmSubscriptionInfo: () => Promise.resolve(),
        };

        commands = new Commands(onstarMock);
    });

    it('should return an array of function names', () => {
        const functionNames = Commands.getFunctionNames();
        assert(Array.isArray(functionNames));
        assert(functionNames.length > 0);
        functionNames.forEach(name => {
            assert(typeof commands[name] === 'function');
        });
    });

    it('should call getAccountVehicles method', async () => {
        const result = await commands.getAccountVehicles();
        assert.strictEqual(result, undefined);
    });

    it('should call startVehicle method', async () => {
        const result = await commands.startVehicle();
        assert.strictEqual(result, undefined);
    });

    it('should pass startVehicle options through to start', async () => {
        const calls = [];
        const startCommands = new Commands({ start: (options) => { calls.push(options); return Promise.resolve(); } });
        await startCommands.startVehicle({ cabinTemperature: 21 });
        await startCommands.startVehicle();
        assert.deepStrictEqual(calls, [{ cabinTemperature: 21 }, {}]);
    });

    it('should call cancelStartVehicle method', async () => {
        const result = await commands.cancelStartVehicle();
        assert.strictEqual(result, undefined);
    });

    it('should call alert method', async () => {
        const result = await commands.alert({});
        assert.strictEqual(result, undefined);
    });

    it('should call alertFlash method', async () => {
        const result = await commands.alertFlash({});
        assert.strictEqual(result, undefined);
    });

    it('should call alertHonk method', async () => {
        const result = await commands.alertHonk({});
        assert.strictEqual(result, undefined);
    });

    it('should call cancelAlert method', async () => {
        const result = await commands.cancelAlert();
        assert.strictEqual(result, undefined);
    });

    it('should call flashLights method', async () => {
        const result = await commands.flashLights({});
        assert.strictEqual(result, undefined);
    });

    it('should call stopLights method', async () => {
        const result = await commands.stopLights();
        assert.strictEqual(result, undefined);
    });

    it('should call lockDoor method', async () => {
        const result = await commands.lockDoor({});
        assert.strictEqual(result, undefined);
    });

    it('should call unlockDoor method', async () => {
        const result = await commands.unlockDoor({});
        assert.strictEqual(result, undefined);
    });

    it('should call lockTrunk method', async () => {
        const result = await commands.lockTrunk({});
        assert.strictEqual(result, undefined);
    });

    it('should call unlockTrunk method', async () => {
        const result = await commands.unlockTrunk({});
        assert.strictEqual(result, undefined);
    });

    it('should call setChargeLevelTarget method', async () => {
        const result = await commands.setChargeLevelTarget(80, {});
        assert.strictEqual(result, undefined);
    });

    it('should call stopCharging method', async () => {
        const result = await commands.stopCharging({});
        assert.strictEqual(result, undefined);
    });

    it('should call chargeOverride method (deprecated)', async () => {
        const result = await commands.chargeOverride({});
        assert.strictEqual(result, undefined);
    });

    it('should call cancelChargeOverride method (deprecated)', async () => {
        const result = await commands.cancelChargeOverride({});
        assert.strictEqual(result, undefined);
    });

    it('should call getChargingProfile method (deprecated)', async () => {
        const result = await commands.getChargingProfile();
        assert.strictEqual(result, undefined);
    });

    it('should call setChargingProfile method (deprecated)', async () => {
        const result = await commands.setChargingProfile({});
        assert.strictEqual(result, undefined);
    });

    it('should call getLocation method', async () => {
        const result = await commands.getLocation();
        assert.strictEqual(result, undefined);
    });

    it('should call diagnostics method', async () => {
        const result = await commands.diagnostics({});
        assert.strictEqual(result, undefined);
    });

    it('should call dumpDiagnostics method', async () => {
        const result = await commands.dumpDiagnostics();
        assert.strictEqual(result, undefined);
    });

    it('dumpDiagnostics should delegate to onstar.diagnostics', async () => {
        let called = false;
        const cmds = new Commands({ diagnostics: () => { called = true; return Promise.resolve('RAW'); } });
        const result = await cmds.dumpDiagnostics();
        assert.strictEqual(called, true);
        assert.strictEqual(result, 'RAW');
    });

    // it('should call enginerpm method', async () => {
    //     const result = await commands.enginerpm({});
    //     assert.strictEqual(result, undefined);
    // });

    it('should call getVehicleDetails method', async () => {
        const result = await commands.getVehicleDetails();
        assert.strictEqual(result, undefined);
    });

    it('should call getOnstarPlan method', async () => {
        const result = await commands.getOnstarPlan();
        assert.strictEqual(result, undefined);
    });

    it('should call getEVChargingMetrics method', async () => {
        const result = await commands.getEVChargingMetrics();
        assert.strictEqual(result, undefined);
    });

    it('should call refreshEVChargingMetrics method', async () => {
        const result = await commands.refreshEVChargingMetrics();
        assert.ok(result);
        assert.strictEqual(result.status, 'success');
        assert.ok(result.response.data.results);
        assert.strictEqual(result.response.data.results.length, 1);
        
        const metrics = result.response.data.results[0];
        assert.strictEqual(metrics.origin, 'papi');
        assert.strictEqual(metrics.cplug, 'unplugged');
        assert.strictEqual(metrics.cstate, 'UNCONNECTED');
        assert.strictEqual(metrics.ign, 'off');
        assert.strictEqual(metrics.soc, 67.6);
        
        // Verify null fields are present
        assert.strictEqual(metrics.dir, null);
        assert.strictEqual(metrics.dop, null);
        assert.strictEqual(metrics.cpwr, null);
        assert.strictEqual(metrics.ctype, null);
    });

    it('should call getVehicleRecallInfo method', async () => {
        const result = await commands.getVehicleRecallInfo();
        assert.strictEqual(result, undefined);
    });

    it('should call getWarrantyInfo method', async () => {
        const result = await commands.getWarrantyInfo();
        assert.strictEqual(result, undefined);
    });

    it('should call getSxmSubscriptionInfo method', async () => {
        const result = await commands.getSxmSubscriptionInfo();
        assert.strictEqual(result, undefined);
    });
});