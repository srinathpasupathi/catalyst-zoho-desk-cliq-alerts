'use strict';

const { setTimeout: sleep } = require('timers/promises');
const { zcAuth } = require('@zcatalyst/auth');
const { Datastore } = require('@zcatalyst/datastore');
const { OwnError } = require('./errors');

const TABLE = 'DeskAlertEvents';
const isBusy = (err) => Boolean(err) && (Number(err.statusCode) === 429 || /TOO_MANY_REQUESTS/.test(String(err.code)));

async function openStore(req) {
  // Admin scope, because Zoho Desk is not a signed-in Catalyst user. The token was checked before this.
  // Always pass the app to the service class, so calls run with the scope you chose.
  const app = await zcAuth.init(req, { scope: 'admin' });
  const db = new Datastore(app);

  async function patiently(call) {
    for (let n = 1; ; n++) {
      try { return await call(); } catch (err) {
        if (!isBusy(err) || n === 3) throw err;
        await sleep(150 * n * (0.5 + Math.random()));
      }
    }
  }

  return {
    // Saves an event once. event_key is unique.
    async save(row) {
      try {
        await patiently(() => db.table(TABLE).insertRow(row));
        return true;
      } catch (err) {
        // Is it there already, or did the insert fail? Look, and trust only the row.
        if (!/^[0-9a-f]{64}$/.test(row.event_key)) throw new OwnError('Unexpected event key');
        const found = await patiently(() => db.executeZCQLQuery(`SELECT ROWID FROM ${TABLE} WHERE event_key = '${row.event_key}'`));
        if (!found.length) throw err;
        return false;
      }
    }
  };
}

module.exports = { openStore, isBusy };
