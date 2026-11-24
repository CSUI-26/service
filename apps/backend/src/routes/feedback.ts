import type { FastifyInstance } from 'fastify';
import {
  blockUnauthorized,
  hasAnyPermission,
  hasPermission,
  requireWhitelisted,
} from '../middleware/auth.js';
import * as repo from '../db/repository.js';
import {
  FeedbackCategorySchema,
  FeedbackMessageCreateSchema,
  FeedbackMessageUpdateSchema,
  FeedbackThreadCreateSchema,
  FeedbackThreadUpdateSchema,
  RequestStatusSchema,
} from '../schemas/index.js';
import { parsePaging } from './courses.js';

function parsePositiveId(raw: string): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

export async function feedbackRoutes(fastify: FastifyInstance) {
  const preHandler = [blockUnauthorized(), requireWhitelisted()];

  fastify.get('/api/v1/feedback', { preHandler }, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const query = req.query as {
      category?: string;
      status?: string;
      search?: string;
      scope?: string;
      page?: string;
      limit?: string;
    };

    const { page, limit } = parsePaging(query);
    const parsedCategory =
      query.category && query.category !== ''
        ? FeedbackCategorySchema.safeParse(query.category)
        : null;
    const parsedStatus =
      query.status && query.status !== ''
        ? RequestStatusSchema.safeParse(query.status)
        : null;

    const canReadAll = hasAnyPermission(req.user, ['feedback:read_all', 'feedback:manage']);
    const forceMine = !canReadAll || query.scope === 'mine';

    return repo.getFeedbackThreads({
      authorNpm: forceMine ? req.user!.npm! : undefined,
      category: parsedCategory?.success ? parsedCategory.data : undefined,
      status: parsedStatus?.success ? parsedStatus.data : undefined,
      search: query.search?.trim() || undefined,
      page,
      limit,
    });
  });

  fastify.post('/api/v1/feedback', { preHandler }, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const body = FeedbackThreadCreateSchema.parse(req.body);
    const created = await repo.createFeedbackThread(req.user!.npm!, body);
    return reply.code(201).send({ data: created });
  });

  fastify.get('/api/v1/feedback/:id', { preHandler }, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const id = parsePositiveId((req.params as { id: string }).id);
    if (!id) return reply.code(400).send({ error: 'Invalid feedback thread ID' });

    const thread = await repo.getFeedbackThreadById(id);
    if (!thread) return reply.code(404).send({ error: 'Feedback thread not found' });

    const canReadAll = hasAnyPermission(req.user, ['feedback:read_all', 'feedback:manage']);
    if (!canReadAll && thread.authorNpm !== req.user?.npm) {
      return reply.code(403).send({ error: 'Forbidden: thread belongs to another member' });
    }

    return { data: thread };
  });

  fastify.put('/api/v1/feedback/:id', { preHandler }, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const id = parsePositiveId((req.params as { id: string }).id);
    if (!id) return reply.code(400).send({ error: 'Invalid feedback thread ID' });

    const thread = await repo.getFeedbackThreadById(id);
    if (!thread) return reply.code(404).send({ error: 'Feedback thread not found' });

    const canManage = hasPermission(req.user, 'feedback:manage');
    if (!canManage && thread.authorNpm !== req.user?.npm) {
      return reply.code(403).send({ error: 'Forbidden: thread belongs to another member' });
    }

    const body = FeedbackThreadUpdateSchema.parse(req.body);
    if (!canManage && body.status !== undefined && body.status !== 'closed') {
      return reply.code(403).send({ error: 'Forbidden: members can only close their own threads' });
    }

    const updated = await repo.updateFeedbackThread(id, body);
    if (!updated) return reply.code(404).send({ error: 'Feedback thread not found' });
    return { data: updated };
  });

  fastify.delete('/api/v1/feedback/:id', { preHandler }, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const id = parsePositiveId((req.params as { id: string }).id);
    if (!id) return reply.code(400).send({ error: 'Invalid feedback thread ID' });

    const thread = await repo.getFeedbackThreadById(id);
    if (!thread) return reply.code(404).send({ error: 'Feedback thread not found' });

    const canManage = hasPermission(req.user, 'feedback:manage');
    if (!canManage && thread.authorNpm !== req.user?.npm) {
      return reply.code(403).send({ error: 'Forbidden: thread belongs to another member' });
    }

    await repo.deleteFeedbackThread(id);
    return { data: { id } };
  });

  fastify.post('/api/v1/feedback/:id/messages', { preHandler }, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const id = parsePositiveId((req.params as { id: string }).id);
    if (!id) return reply.code(400).send({ error: 'Invalid feedback thread ID' });

    const thread = await repo.getFeedbackThreadById(id);
    if (!thread) return reply.code(404).send({ error: 'Feedback thread not found' });

    const canManage = hasPermission(req.user, 'feedback:manage');
    if (!canManage && thread.authorNpm !== req.user?.npm) {
      return reply.code(403).send({ error: 'Forbidden: thread belongs to another member' });
    }

    if (!canManage && (thread.status === 'resolved' || thread.status === 'closed')) {
      return reply.code(400).send({ error: 'Thread is closed for new replies' });
    }

    const body = FeedbackMessageCreateSchema.parse(req.body);
    const authorRole = canManage ? 'admin' : 'user';
    const created = await repo.createFeedbackMessage(id, req.user!.npm!, authorRole, body);
    return reply.code(201).send({ data: created });
  });

  fastify.put(
    '/api/v1/feedback/:id/messages/:messageId',
    { preHandler },
    async (req, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const params = req.params as { id: string; messageId: string };
      const id = parsePositiveId(params.id);
      const messageId = parsePositiveId(params.messageId);
      if (!id || !messageId) {
        return reply.code(400).send({ error: 'Invalid thread or message ID' });
      }

      const thread = await repo.getFeedbackThreadById(id);
      if (!thread) return reply.code(404).send({ error: 'Feedback thread not found' });

      const message = await repo.getFeedbackMessageById(messageId);
      if (!message || message.threadId !== id) {
        return reply.code(404).send({ error: 'Message not found' });
      }

      const canManage = hasPermission(req.user, 'feedback:manage');
      if (!canManage && message.authorNpm !== req.user?.npm) {
        return reply.code(403).send({ error: 'Forbidden: cannot edit another member message' });
      }

      const body = FeedbackMessageUpdateSchema.parse(req.body);
      const updated = await repo.updateFeedbackMessage(id, messageId, body);
      if (!updated) return reply.code(404).send({ error: 'Message not found' });
      return { data: updated };
    },
  );

  fastify.delete(
    '/api/v1/feedback/:id/messages/:messageId',
    { preHandler },
    async (req, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const params = req.params as { id: string; messageId: string };
      const id = parsePositiveId(params.id);
      const messageId = parsePositiveId(params.messageId);
      if (!id || !messageId) {
        return reply.code(400).send({ error: 'Invalid thread or message ID' });
      }

      const thread = await repo.getFeedbackThreadById(id);
      if (!thread) return reply.code(404).send({ error: 'Feedback thread not found' });

      const message = await repo.getFeedbackMessageById(messageId);
      if (!message || message.threadId !== id) {
        return reply.code(404).send({ error: 'Message not found' });
      }

      const canManage = hasPermission(req.user, 'feedback:manage');
      if (!canManage && message.authorNpm !== req.user?.npm) {
        return reply.code(403).send({ error: 'Forbidden: cannot delete another member message' });
      }

      await repo.deleteFeedbackMessage(id, messageId);
      return { data: { id: messageId } };
    },
  );
}
