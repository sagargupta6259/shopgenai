'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { ModuleWorkspaceHub } from '@/components/ModuleWorkspaceHub';
import { ModuleSlug } from '@/lib/navigation';

export default function ModuleWorkspacePage() {
  const params = useParams<{ module: string }>();
  const slug = (params?.module || 'products') as ModuleSlug;
  return <ModuleWorkspaceHub slug={slug} />;
}
