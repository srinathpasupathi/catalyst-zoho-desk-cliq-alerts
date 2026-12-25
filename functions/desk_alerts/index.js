'use strict';

const { check } = require('./checker');
const { OwnError, describe } = require('./errors');
const { readSettings } = require('./settings');
const open = require('./store');

function remainingMs(context) {
  const ms = Number(context.getRemainingExecutionTimeMs());
  if (!Number.isFinite(ms)) throw new OwnError('Could not read the remaining execution time');
  return ms;
}

module.exports = async (jobRequest, context) => {
  try {
    const settings = readSettings(process.env); // first, so that a wrong setting stops the job before it does anything
    const store = await open(context);
    const counts = await check({ store, settings, now: Date.now, remainingMs: () => remainingMs(context), log: console.error });
    console.log('Check finished', JSON.stringify(counts));
    // A failed job is easy to spot in the console.
    if (counts.failed) context.closeWithFailure(); else context.closeWithSuccess();
  } catch (err) {
    console.error('Job failed', describe(err));
    context.closeWithFailure();
  }
};
