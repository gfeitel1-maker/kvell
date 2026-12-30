import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const jobs = ['Verify merged tree', 'Lint, tests and build', 'Rust engine', 'Screens (1 of 2)', 'Screens (2 of 2)', 'Words on a strange sheet', 'Screen check'];
const commit = /^[a-f0-9]{40}$/;

export async function reusableRun({repo, sha, tree, before, now}, read) {
    try {
        if (![sha,tree,before].every(value=>commit.test(value))) return null;
        const prs = await read('commits/' + sha + '/pulls');
        if (prs.length !== 1) return null;
        const [pr] = prs;
        const head = pr.head.sha;
        if (pr.merge_commit_sha !== sha || !commit.test(head) || pr.head.repo.full_name !== repo ||
            pr.base.repo.full_name !== repo || pr.base.ref !== 'main') return null;
        const {workflow_runs:[run]} = await read('actions/workflows/ci.yml/runs?event=pull_request&head_sha=' + head);
        if (run.path !== '.github/workflows/ci.yml' || run.event !== 'pull_request' || run.status !== 'completed' ||
            run.conclusion !== 'success' || run.head_sha !== head || run.head_repository.full_name !== repo ||
            !Array.isArray(run.pull_requests)) return null;
        let sources = run.pull_requests;
        if (sources.length === 0) {
            sources = await read('commits/' + head + '/pulls');
            if (!Array.isArray(sources) || sources.length !== 1) return null;
            const [linked] = sources;
            if (!(Date.parse(pr.created_at) <= Date.parse(run.created_at)) || linked.created_at !== pr.created_at ||
                pr.head.ref !== run.head_branch || pr.base.sha !== before ||
                !run.head_branch || linked.head.ref !== run.head_branch || linked.merge_commit_sha !== sha ||
                linked.merged_at !== pr.merged_at || linked.head.repo.full_name !== repo ||
                linked.base.repo.full_name !== repo) return null;
        }
        const [source] = sources;
        if (sources.length !== 1 || source.number !== pr.number || source.head.sha !== head ||
            source.base.sha !== before || source.base.ref !== 'main') return null;
        const [start,end,merged] = [run.created_at, run.updated_at, pr.merged_at].map(Date.parse);
        if (!(now - 86400000 <= start && start <= end && end <= merged && merged <= now)) return null;
        const tested = /^CI ([a-f0-9]{40})$/.exec(run.display_title)?.[1];
        if (!tested || !Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt)) return null;
        const merge = await read('git/commits/' + tested);
        if (merge.sha !== tested || merge.tree.sha !== tree || merge.parents.length !== 2 ||
            merge.parents[0].sha !== before || merge.parents[1].sha !== head) return null;
        const report = await read('actions/runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs');
        if (report.total_count !== jobs.length || report.jobs.length !== jobs.length ||
            !jobs.every(name=>report.jobs.some(job=>job.name === name && job.conclusion === 'success'))) return null;
        return run.id;
    } catch {
        return null;
    }
}

if (import.meta.main) {
    const {GITHUB_REPOSITORY:repo,GITHUB_SHA:sha,BEFORE:before,GITHUB_OUTPUT} = process.env;
    const git = (...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
    if (commit.test(before) && git('rev-parse','HEAD') === sha && git('rev-parse','HEAD^') === before &&
        !git('diff','--name-only',before,sha,'--','.github','scripts/ci-proof.mjs')) {
        const signal = AbortSignal.timeout(15000);
        const run = await reusableRun({repo,sha,tree:git('rev-parse','HEAD^{tree}'),before,now:Date.now()},async path=>{
            const response = await fetch('https://api.github.com/repos/' + repo + '/' + path,{signal,redirect:'error'});
            if (!response.ok) throw Error('No evidence');
            return response.json();
        });
        if (run) {
            console.log('Matched PR run ' + run + ' for ' + sha);
            appendFileSync(GITHUB_OUTPUT,'reuse=true\n');
        } else console.log('No matching proof. Running full CI.');
    }
}
