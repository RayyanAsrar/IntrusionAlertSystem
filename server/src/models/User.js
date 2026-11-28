import mongoose from 'mongoose';

// Used from Phase 4 (dashboard login); defined now so the collection exists.
const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
});

export const User = mongoose.model('User', userSchema);
