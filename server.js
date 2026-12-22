require('dotenv').config();
// Months and days follow South African time (plays at 00:30 on the 1st belong to the new month)
process.env.TZ = process.env.TZ || 'Africa/Johannesburg';
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const authRoutes = require('./routes/auth');
const artistAuthRoutes = require('./routes/artistAuth');
const trackRoutes = require('./routes/tracks');
const artistRoutes = require('./routes/artists');
const streamRoutes = require('./routes/streams');
const passRoutes = require('./routes/pass');
const reelRoutes = require('./routes/reels');
const uploadRoutes = require('./routes/uploads');
const adminRoutes = require('./routes/admin');

const app = express();

app.use(cors());
// Keep the raw body so webhook signatures can be checked
app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf.toString('utf8'); } }));

app.get('/', (req, res) => res.json({ status: 'MzansiBeats API running' }));

// GET /api/health — is the server up, and can it reach the database?
const DB_STATES = ['disconnected', 'connected', 'connecting', 'disconnecting'];
app.get('/api/health', (req, res) => {
  const db = DB_STATES[mongoose.connection.readyState] || 'unknown';
  res.status(db === 'connected' ? 200 : 503).json({
    ok: db === 'connected',
    database: db,
    storage: require('./utils/storage').isConfigured() ? 'configured' : 'not configured',
    version: (process.env.RAILWAY_GIT_COMMIT_SHA || 'local').slice(0, 7),
    uptimeSeconds: Math.round(process.uptime()),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/artist-auth', artistAuthRoutes);
app.use('/api/tracks', trackRoutes);
app.use('/api/artists', artistRoutes);
app.use('/api/streams', streamRoutes);
app.use('/api/pass', passRoutes);
app.use('/api/reels', reelRoutes);
app.use('/api/uploads', uploadRoutes);
app.use('/api/admin', adminRoutes);

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => console.log(`MzansiBeats API listening on port ${PORT}`));

// Connect to MongoDB, and keep retrying if the first attempt fails
// (a brief network blip at start-up used to leave the server unable to reach the database until restarted).
const RETRY_SECONDS = 15;
function connectToMongo() {
  mongoose
    .connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 })
    .then(() => console.log('Connected to MongoDB'))
    .catch((err) => {
      console.error(`MongoDB connection failed: ${err.message}. Retrying in ${RETRY_SECONDS}s`);
      setTimeout(connectToMongo, RETRY_SECONDS * 1000);
    });
}
mongoose.connection.on('disconnected', () => console.error('MongoDB disconnected'));
mongoose.connection.on('reconnected', () => console.log('MongoDB reconnected'));
connectToMongo();