import FoldRoom from "@/components/FoldRoom";

// /fold/[id] — the Folded Letter room for a given bomb.
export default async function FoldPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <FoldRoom bombId={id} />;
}
