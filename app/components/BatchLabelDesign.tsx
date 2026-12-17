import LabelDesignUpload from "@/app/components/LabelDesignUpload";

export default function BatchLabelDesign({ batchId }: { batchId: string }) {
  return <LabelDesignUpload entity="batch" entityId={batchId} />;
}
