import mongoose from 'mongoose';

const errorLogSchema = new mongoose.Schema(
  {
    area: {
      type: String,
      required: [true, 'El área del error es obligatoria'],
      trim: true,
      maxlength: 60
    },
    descripcion: {
      type: String,
      required: [true, 'La descripción del error es obligatoria'],
      trim: true,
      maxlength: 500
    },
    corregido: {
      type: Boolean,
      default: false
    },
    fecha: {
      type: Date,
      default: Date.now
    }
  },
  { _id: true }
);

const studentStateSchema = new mongoose.Schema(
  {
    nombre: {
      type: String,
      default: 'Eyilber',
      trim: true
    },
    modoActual: {
      type: String,
      enum: ['explicacion', 'socratico', 'auditoria', 'examen'],
      default: 'socratico'
    },
    temaActual: {
      type: String,
      default: 'Redes, Sistemas y Ciberseguridad',
      trim: true,
      maxlength: 120
    },
    temasDominados: [
      {
        type: String,
        trim: true
      }
    ],
    erroresCometidos: [errorLogSchema]
  },
  { timestamps: true }
);

export default mongoose.model('StudentState', studentStateSchema);