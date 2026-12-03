import { Router } from 'express';
import mongoose from 'mongoose';
import StudentState from '../models/StudentState.js';
import Session from '../models/Session.js';
import { buildSystemPrompt } from '../prompts/mentorPrompt.js';
import { generateTutorReply } from '../services/aiService.js';

const router = Router();
const MODOS_VALIDOS = ['explicacion', 'socratico', 'auditoria', 'examen'];

async function getOrCreateStudentState() {
  let state = await StudentState.findOne();
  if (!state) {
    state = await StudentState.create({});
  }
  return state;
}

function getUpstreamStatus(error) {
  const status = error?.status || error?.response?.status;
  return status === 503 || status === 504 ? status : null;
}

router.get('/estado', async (_req, res, next) => {
  try {
    const state = await getOrCreateStudentState();
    res.json(state);
  } catch (error) {
    next(error);
  }
});

router.post('/errores', async (req, res, next) => {
  try {
    const { area, descripcion } = req.body;

    if (typeof area !== 'string' || !area.trim() || typeof descripcion !== 'string' || !descripcion.trim()) {
      return res.status(400).json({ error: 'Los campos "area" y "descripcion" son obligatorios.' });
    }

    const state = await getOrCreateStudentState();
    state.erroresCometidos.push({
      area: area.trim(),
      descripcion: descripcion.trim(),
      corregido: false
    });

    await state.save();
    res.status(201).json(state);
  } catch (error) {
    next(error);
  }
});

router.patch('/errores/:id/corregido', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'ID de error no válido.' });
    }

    const state = await getOrCreateStudentState();
    const errorItem = state.erroresCometidos.id(id);
    if (!errorItem) {
      return res.status(404).json({ error: 'Error no encontrado en el registro.' });
    }

    errorItem.corregido = true;
    await state.save();
    res.json(state);
  } catch (error) {
    next(error);
  }
});

router.post('/chat', async (req, res, next) => {
  const prevState = { modoActual: null, temaActual: null, modified: false };
  let state = null;

  try {
    const { mensaje, sessionId, modo, tema } = req.body;

    if (typeof mensaje !== 'string' || !mensaje.trim()) {
      return res.status(400).json({ error: 'El campo "mensaje" debe ser un texto no vacío.' });
    }

    if (mensaje.length > 4000) {
      return res.status(400).json({ error: 'El mensaje supera el límite de 4000 caracteres.' });
    }

    if (modo !== undefined && !MODOS_VALIDOS.includes(modo)) {
      return res.status(400).json({ error: `Modo inválido. Usa: ${MODOS_VALIDOS.join(', ')}` });
    }

    let existingSession = null;
    if (sessionId !== undefined) {
      if (!mongoose.Types.ObjectId.isValid(sessionId)) {
        return res.status(400).json({ error: 'sessionId no válido.' });
      }
      existingSession = await Session.findById(sessionId);
      if (!existingSession) {
        return res.status(404).json({ error: 'Sesión no encontrada.' });
      }
    }

    state = await getOrCreateStudentState();
    prevState.modoActual = state.modoActual;
    prevState.temaActual = state.temaActual;

    if (modo !== undefined && state.modoActual !== modo) {
      state.modoActual = modo;
      prevState.modified = true;
    }

    if (typeof tema === 'string' && tema.trim()) {
      const nuevoTema = tema.trim().slice(0, 120);
      if (state.temaActual !== nuevoTema) {
        state.temaActual = nuevoTema;
        prevState.modified = true;
      }
    }

    const history = existingSession ? existingSession.mensajes.slice(-10) : [];
    const systemPrompt = buildSystemPrompt(state);
    const cleanMessage = mensaje.trim();

    const respuesta = await generateTutorReply({
      systemPrompt,
      history,
      userMessage: cleanMessage
    });

    if (prevState.modified) {
      await state.save();
    }

    const targetSession =
      existingSession ||
      new Session({
        tema: state.temaActual,
        mensajes: []
      });

    targetSession.mensajes.push(
      { role: 'user', content: cleanMessage },
      { role: 'assistant', content: respuesta }
    );

    await targetSession.save();

    res.json({
      sessionId: targetSession._id,
      modoActual: state.modoActual,
      temaActual: state.temaActual,
      respuesta
    });
  } catch (error) {
    if (state && prevState.modified) {
      state.modoActual = prevState.modoActual;
      state.temaActual = prevState.temaActual;
      await state.save().catch(() => {});
    }

    const upstreamStatus = getUpstreamStatus(error);
    if (upstreamStatus) {
      return res.status(upstreamStatus).json({
        error:
          upstreamStatus === 504
            ? 'El modelo tardó demasiado en responder (tiempo de espera agotado).'
            : 'El modelo está temporalmente saturado. Intenta de nuevo en unos segundos.'
      });
    }

    next(error);
  }
});

export default router;