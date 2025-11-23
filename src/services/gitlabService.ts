import axios from 'axios';
import { logger } from '../utils/logger.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import { upsertCodeCache } from './codeCacheService.js';

export interface GitLabProject {
  id: number;
  name: string;
  path_with_namespace: string;
  default_branch: string | null;
  web_url: string;
}

export interface GitLabTreeItem {
  id: string;
  type: 'tree' | 'blob' | 'commit';
  path: string;
  name: string;
  mode: string;
}

export interface CandidateFile {
  project: GitLabProject;
  filePath: string;
  content: string;
  webUrl: string;
}

class GitLabService {
  async listGroupProjects(): Promise<GitLabProject[]> {
    const cfg = getRuntimeConfig();
    const client = axios.create({ baseURL: cfg.gitlab.baseUrl, headers: { 'PRIVATE-TOKEN': cfg.gitlab.token } });
    const projects: GitLabProject[] = [];
    let page = 1;
    const perPage = 50;
    while (true) {
      const res = await client.get(`/api/v4/groups/${cfg.gitlab.groupId}/projects`, {
        params: { per_page: perPage, page, include_subgroups: true },
      });
      const batch = res.data as GitLabProject[];
      projects.push(...batch);
      if (batch.length < perPage) break;
      page += 1;
    }
    logger.debug({ projects: projects.length }, 'Fetched projects');
    return projects;
  }

  async getRepositoryTree(projectId: number, path?: string): Promise<GitLabTreeItem[]> {
    const cfg = getRuntimeConfig();
    const client = axios.create({ baseURL: cfg.gitlab.baseUrl, headers: { 'PRIVATE-TOKEN': cfg.gitlab.token } });
    const res = await client.get(`/api/v4/projects/${projectId}/repository/tree`, {
      params: { recursive: true, per_page: 100, path },
    });
    return res.data as GitLabTreeItem[];
  }

  async getFileContent(projectId: number, filePath: string, ref?: string): Promise<string> {
    const cfg = getRuntimeConfig();
    const refName = ref || cfg.gitlab.defaultBranch;
    const client = axios.create({ baseURL: cfg.gitlab.baseUrl, headers: { 'PRIVATE-TOKEN': cfg.gitlab.token } });
    const encodedPath = encodeURIComponent(filePath);
    const res = await client.get(`/api/v4/projects/${projectId}/repository/files/${encodedPath}/raw`, {
      params: { ref: refName },
      responseType: 'text',
    });
    return res.data as string;
  }

  buildFileUrl(project: GitLabProject, filePath: string, lineStart?: number, lineEnd?: number): string {
    const cfg = getRuntimeConfig();
    const branch = project.default_branch || cfg.gitlab.defaultBranch;
    const hash = lineStart ? `#L${lineStart}${lineEnd ? `-${lineEnd}` : ''}` : '';
    return `${cfg.gitlab.baseUrl}/${project.path_with_namespace}/-/blob/${branch}/${filePath}${hash}`;
  }

  async findCandidateFiles(keywords: string[], limit: number): Promise<CandidateFile[]> {
    const projects = await this.listGroupProjects();
    const lowered = keywords.map((k) => k.toLowerCase()).filter(Boolean);
    const preferredDirs = ['backend', 'frontend', 'mobile'];
    const candidates: CandidateFile[] = [];

    for (const project of projects) {
      const cfg = getRuntimeConfig();
      const branch = project.default_branch || cfg.gitlab.defaultBranch;
      for (const dir of preferredDirs) {
        try {
          const tree = await this.getRepositoryTree(project.id, dir);
          const files = tree.filter((item) => item.type === 'blob');
          for (const file of files) {
            const fileLower = file.path.toLowerCase();
            const matchScore = lowered.reduce((acc, kw) => acc + (fileLower.includes(kw) ? 1 : 0), 0);
            if (matchScore === 0) continue;
            const content = await this.getFileContent(project.id, file.path, branch);
            const contentLower = content.toLowerCase();
            const contentScore = lowered.reduce((acc, kw) => acc + (contentLower.includes(kw) ? 1 : 0), 0);
            if (contentScore === 0 && matchScore === 0) continue;
            candidates.push({
              project,
              filePath: file.path,
              content,
              webUrl: this.buildFileUrl(project, file.path),
            });
            if (candidates.length >= limit) return candidates;
          }
        } catch (err: any) {
          logger.warn({ err: err.message, project: project.name }, 'Failed to scan dir');
        }
      }
    }
    return candidates;
  }

  async syncCodeCache(maxFilesPerProject = 200, maxFileSizeBytes = 100 * 1024) {
    const projects = await this.listGroupProjects();
    for (const project of projects) {
      const branch = project.default_branch || getRuntimeConfig().gitlab.defaultBranch;
      let fetched = 0;
      for (const dir of ['backend', 'frontend', 'mobile']) {
        try {
          const tree = await this.getRepositoryTree(project.id, dir);
          const files = tree.filter((item) => item.type === 'blob');
          for (const file of files) {
            if (fetched >= maxFilesPerProject) break;
            const content = await this.getFileContent(project.id, file.path, branch);
            if (content.length > maxFileSizeBytes) continue;
            await upsertCodeCache([{ projectId: project.id, projectName: project.name, filePath: file.path, content }]);
            fetched += 1;
          }
        } catch (err: any) {
          logger.warn({ err: err.message, project: project.name, dir }, 'Failed to sync dir');
        }
      }
      logger.info({ project: project.name, fetched }, 'Code cache synced for project');
    }
  }
}

export const gitlabService = new GitLabService();
