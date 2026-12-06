const session = require('express-session');

const DEFAULT_SESSION_MS = 8 * 60 * 60 * 1000;

class MySQLSessionStore extends session.Store {
  constructor(pool) {
    super();
    this.pool = pool;
  }

  get(sessionId, callback) {
    this.pool.execute(
      'SELECT session_data, expires_at FROM app_sessions WHERE session_id = ?',
      [sessionId]
    ).then(async ([rows]) => {
      if (!rows.length) return callback(null, null);
      if (Number(rows[0].expires_at) <= Date.now()) {
        await this.pool.execute('DELETE FROM app_sessions WHERE session_id = ?', [sessionId]);
        return callback(null, null);
      }
      callback(null, JSON.parse(rows[0].session_data));
    }).catch(callback);
  }

  set(sessionId, sessionData, callback) {
    const expiresAt = this.expiration(sessionData);
    this.pool.execute(
      `INSERT INTO app_sessions (session_id, expires_at, session_data) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE expires_at = VALUES(expires_at), session_data = VALUES(session_data)`,
      [sessionId, expiresAt, JSON.stringify(sessionData)]
    ).then(() => callback && callback(null)).catch((error) => callback && callback(error));
  }

  touch(sessionId, sessionData, callback) {
    this.pool.execute(
      'UPDATE app_sessions SET expires_at = ? WHERE session_id = ?',
      [this.expiration(sessionData), sessionId]
    ).then(() => callback && callback(null)).catch((error) => callback && callback(error));
  }

  destroy(sessionId, callback) {
    this.pool.execute('DELETE FROM app_sessions WHERE session_id = ?', [sessionId])
      .then(() => callback && callback(null))
      .catch((error) => callback && callback(error));
  }

  expiration(sessionData) {
    const cookieExpiry = sessionData.cookie && sessionData.cookie.expires;
    const expiry = cookieExpiry ? new Date(cookieExpiry).getTime() : Date.now() + DEFAULT_SESSION_MS;
    return Number.isFinite(expiry) ? expiry : Date.now() + DEFAULT_SESSION_MS;
  }
}

module.exports = MySQLSessionStore;
