'use strict';

// The two tables from the README.
const int = { type: 'int' };
module.exports = {
  DeskAlertEvents: {
    event_key: { max: 64, unique: true, mandatory: true }, ticket_id: { max: 20, mandatory: true }, kind: { max: 10, mandatory: true },
    event_time: { type: 'int', mandatory: true }, status_type: { max: 20 }, created_at: int, due_at: int, ticket_number: { max: 20 },
    subject: { max: 150 }, ticket_priority: { max: 40 }, department_id: { max: 20 }, web_url: { max: 255 }, received_at: int
  },
  DeskAlertPosts: {
    attempt_key: { max: 50, unique: true, mandatory: true }, ticket_id: { max: 20, mandatory: true }, alert_level: { max: 10, mandatory: true },
    attempt: int, outcome: { max: 12, mandatory: true }, run_id: { max: 36, mandatory: true }, claimed_at: int, next_try_at: int, posted_at: int
  }
};
