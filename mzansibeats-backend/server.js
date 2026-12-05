require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const authRoutes = require('./routes/auth');
const artistAuthRoutes = require('./routes/artistAuth');
const trackRoutes = require('./routes/tracks');
const artistRoutes = require('./routes/artists');
const streamRoutes = require('./routes/streams');

const app = express();

app.use(cors());
app.use(express.json());

// Health check
app.get('/', (req, res) => res.json({ status: 'MzansiBeats API running' }));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/artist-auth', artistAuthRoutes);
app.use('/api/tracks', trackRoutes);
app.use('/api/artists', artistRoutes);
app.use('/api/streams', streamRoutes);

// Connect to MongoDB and start server
const PORT = process.env.PORT || 3000;

mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => {
    console.log('Connected to MongoDB');
    app.listen(PORT, () => console.log(`MzansiBeats API listening on port ${PORT}`));
  })
  .catch(err => {
    console.error('MongoDB connection failed:', err.message);
    process.exit(1);
  });
