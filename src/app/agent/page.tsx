import Link from 'next/link';
import { AgentView } from '@/components/agent/agent-view';
import { GuidedDemoView } from '@/components/agent/guided-demo';
import { PageHeader } from '@/components/ui/page-header';
import { getDemo } from '@/services/agent/demo';
import { resolveLiveModel } from '@/services/agent/live-config';
import { parseDemoDataMode } from '@/services/demo-data-source';

interface AgentPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AgentPage({ searchParams }: AgentPageProps) {
  const params = await searchParams;
  const live = resolveLiveModel(process.env).ok;
  if (!live || params['view'] === 'demo') {
    return <GuidedDemoView demo={getDemo(params)} live={live} />;
  }
  const raw = params['demo'];
  const mode = parseDemoDataMode(typeof raw === 'string' ? raw : null);
  return (
    <>
      <PageHeader
        title="Ops Agent"
        description="Ask what to look into first. Each figure links to the page where you can verify it."
      >
        <Link href="/agent?view=demo" className="text-sm font-medium text-accent hover:underline">Explore recorded demo</Link>
      </PageHeader>
      <AgentView mode={mode} />
    </>
  );
}
