import type { Metadata } from 'next';
import CollaborationHub from './CollaborationHub';

export const metadata: Metadata = {
  title: 'Collaborations · Red Planet',
  description: 'Explore independent creators, pitch a collaboration and manage your Red Planet profile and music credits.',
};

export default function CollaborationsPage() {
  return <CollaborationHub/>;
}
