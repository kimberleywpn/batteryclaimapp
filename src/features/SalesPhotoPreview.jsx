import { useEffect, useState } from "react";
import { Alert, Empty, Image, Modal, Spin } from "antd";
import { api } from "../api";
import "./SalesPhotoPreview.css";

const photoGroups = [
  ["Battery Photos", "battery"],
  ["Test Result Photos", "test"],
];

export default function SalesPhotoPreview({ claim, onClose }) {
  const [photos, setPhotos] = useState({ battery: [], test: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api(`/api/claims/${encodeURIComponent(claim.id)}/photos`)
      .then((files) => {
        if (active) setPhotos({ battery: files.battery || [], test: files.test || [] });
      })
      .catch((err) => {
        if (active) setError(err.message || "Could not load photos.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [claim.id]);

  const photoCount = photos.battery.length + photos.test.length;

  return (
    <Modal
      className="sales-photo-modal"
      title={<span>Photos · {claim.serial}</span>}
      open
      width={680}
      zIndex={1100}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      {loading ? (
        <div className="sales-photo-status"><Spin size="small" /> Loading photos…</div>
      ) : error ? (
        <Alert type="error" showIcon message={error} />
      ) : photoCount === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No photos attached to this case" />
      ) : (
        <Image.PreviewGroup preview={{ zIndex: 1300 }}>
          <div className="sales-photo-groups">
            {photoGroups.map(([title, key]) => photos[key].length > 0 && (
              <section key={key}>
                <h3>{title} <span>{photos[key].length}</span></h3>
                <div className="sales-photo-grid">
                  {photos[key].map((photo) => (
                    <figure key={photo.id}>
                      <Image
                        src={`data:${photo.type};base64,${photo.base64}`}
                        alt={photo.name || title}
                        preview={{ mask: "View" }}
                      />
                      <figcaption title={photo.name || "Photo"}>{photo.name || "Photo"}</figcaption>
                    </figure>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </Image.PreviewGroup>
      )}
    </Modal>
  );
}

