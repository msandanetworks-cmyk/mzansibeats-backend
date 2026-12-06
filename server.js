require('dotenv').config();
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

mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => console.log('Connected to MongoDB'))
  .catch(err => console.error('MongoDB connection failed:', err.message));