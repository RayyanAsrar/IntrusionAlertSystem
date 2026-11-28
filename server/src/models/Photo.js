import mongoose from 'mongoose';

const photoSchema = new mongoose.Schema(
  {
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', default: null },
    deviceId: { type: String, required: true },
    filename: { type: String, required: true, unique: true },
    size: { type: Number, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const Photo = mongoose.model('Photo', photoSchema);
