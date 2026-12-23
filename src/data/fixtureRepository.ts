/**
 * Phase 07A fixture repository — dynamically imported only in unconfigured
 * (local preview) builds so the generated fixture JSON (≈340 KB) is not
 * bundled into the configured production app.
 */
import type { ActivityEntry, Member, ReviewEntry, Task, WbsNode } from '../types/task';
import type { TaskRepository } from './repository';
import fixtureMembers from './fixture-members.json';
import fixtureNodes from './fixture-nodes.json';
import fixtureTasks from './fixture-tasks.json';

const FIXTURE_MUTATION_UNAVAILABLE =
  'Lifecycle actions are unavailable in local preview mode. Sign in with the backend connected to make changes.';

export class FixtureTaskRepository implements TaskRepository {
  async listMembers(): Promise<Member[]> {
    return fixtureMembers as Member[];
  }

  async listNodes(): Promise<WbsNode[]> {
    return fixtureNodes as WbsNode[];
  }

  async listTasks(): Promise<Task[]> {
    return fixtureTasks as Task[];
  }

  async getTask(taskId: string): Promise<Task | undefined> {
    return (fixtureTasks as Task[]).find((t) => t.id === taskId);
  }

  async getTaskActivity(): Promise<ActivityEntry[]> {
    return [];
  }

  async getTaskReviews(): Promise<ReviewEntry[]> {
    return [];
  }

  async startTask(): Promise<void> { throw new Error(FIXTURE_MUTATION_UNAVAILABLE); }
  async undoStart(): Promise<void> { throw new Error(FIXTURE_MUTATION_UNAVAILABLE); }
  async addContributor(): Promise<void> { throw new Error(FIXTURE_MUTATION_UNAVAILABLE); }
  async blockTask(): Promise<void> { throw new Error(FIXTURE_MUTATION_UNAVAILABLE); }
  async unblockTask(): Promise<void> { throw new Error(FIXTURE_MUTATION_UNAVAILABLE); }
  async releaseTask(): Promise<void> { throw new Error(FIXTURE_MUTATION_UNAVAILABLE); }
  async submitForReview(): Promise<void> { throw new Error(FIXTURE_MUTATION_UNAVAILABLE); }
  async reviewTask(): Promise<void> { throw new Error(FIXTURE_MUTATION_UNAVAILABLE); }
  async setSuggestedAssignee(): Promise<void> { throw new Error(FIXTURE_MUTATION_UNAVAILABLE); }
}

export const fixtureRepository = new FixtureTaskRepository();
