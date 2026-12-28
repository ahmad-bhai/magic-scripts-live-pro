const express = require('express');
const crypto = require('crypto');
const https = require('https');

const app = express();
app.use(express.json({ limit: '10mb' }));

const FIREBASE_DB_URL = 'https://reactions-maker-site-default-rtdb.firebaseio.com';
const SIGNAL_BASE_URL = process.env.SIGNAL_BASE_URL || 'https://ms-qx-pro-api-v2.vercel.app';

function firebaseRequest(method, path = '', data = null) {
  return new Promise((resolve, reject) => {
    const targetUrl = `${FIREBASE_DB_URL}${path}.json`;
    const urlObj = new URL(targetUrl);

    const options = {
      hostname: urlObj.hostname,
      path: urlObj.pathname + urlObj.search,
      method,
      headers: { 'Content-Type': 'application/json' }
    };

    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          resolve(body ? JSON.parse(body) : null);
        } catch (_) {
          resolve(null);
        }
      });
    });

    req.on('error', reject);
    if (data !== null) req.write(JSON.stringify(data));
    req.end();
  });
}

function hashPassword(password) {
  return crypto.createHash('sha256').update(String(password)).digest('hex');
}

const handleKeyManagement = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const action = String(req.query?.action || body.action || '').trim();
  const email = String(req.query?.email || body.email || '').toLowerCase().trim();
  const password = String(req.query?.password || body.password || '');

  if (!email || !password) {
    return res.status(400).json({ status: 'error', message: 'Email and password are required.' });
  }

  const proKeyId = crypto.createHash('md5').update(email).digest('hex');
  const hashedPassword = hashPassword(password);

  try {
    const proRecord = await firebaseRequest('GET', `/pros/${proKeyId}`);

    if (action === 'auth') {
      if (proRecord) {
        if (proRecord.passwordHash !== hashedPassword) {
          return res.status(401).json({ status: 'error', message: 'Incorrect password.' });
        }
        return res.status(200).json({
          status: 'success',
          message: 'Login successful',
          keys: proRecord.keys ? Object.values(proRecord.keys) : []
        });
      }

      const newPro = {
        email,
        passwordHash: hashedPassword,
        createdAt: new Date().toISOString(),
        keys: {}
      };
      await firebaseRequest('PUT', `/pros/${proKeyId}`, newPro);
      return res.status(200).json({
        status: 'success',
        message: 'Pro account created and synced successfully',
        keys: []
      });
    }

    if (action === 'add') {
      if (!proRecord || proRecord.passwordHash !== hashedPassword) {
        return res.status(401).json({ status: 'error', message: 'Unauthorized access or incorrect password.' });
      }

      const newApiKey = 'KEY_' + crypto.randomBytes(6).toString('hex').toUpperCase();
      const sampleUrl = `${SIGNAL_BASE_URL}/s/ct=1M&tt=1M&chart=UPLOAD_CHART_URL&key=${newApiKey}`;

      const keyObj = {
        key: newApiKey,
        url: sampleUrl,
        createdAt: new Date().toISOString()
      };

      await firebaseRequest('PUT', `/pros/${proKeyId}/keys/${newApiKey}`, keyObj);
      return res.status(200).json({
        status: 'success',
        message: 'API Key generated successfully',
        keyData: keyObj
      });
    }

    if (action === 'delete') {
      const targetKey = String(req.query?.key || body.key || '').trim();
      if (!proRecord || proRecord.passwordHash !== hashedPassword) {
        return res.status(401).json({ status: 'error', message: 'Unauthorized access.' });
      }
      if (!targetKey) {
        return res.status(400).json({ status: 'error', message: 'Key is required.' });
      }

      await firebaseRequest('DELETE', `/pros/${proKeyId}/keys/${encodeURIComponent(targetKey)}`);
      return res.status(200).json({
        status: 'success',
        message: `${targetKey} has been deleted permanently!`
      });
    }

    return res.status(400).json({ status: 'error', message: 'Invalid action specified.' });
  } catch (_) {
    return res.status(500).json({ status: 'error', message: 'Internal server error connecting to pros database.' });
  }
};

app.get('/api/key', handleKeyManagement);
app.post('/api/key', handleKeyManagement);
app.get('/keys', handleKeyManagement);
app.post('/keys', handleKeyManagement);

module.exports = app;
module.exports.default = handleKeyManagement;
